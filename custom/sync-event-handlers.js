"use strict";

const zlib = require("zlib");

var app,
    appSet,
    luxon,
    syncEventProcessor,
    properties;

module.exports.setApp = (v) => { app = v; };
module.exports.setProperties = (v) => { properties = v; };

module.exports.init = (argLuxon, argSEP) => {
  appSet = app.settings;
  luxon = argLuxon;
  syncEventProcessor = argSEP;
};

module.exports.lineParsers = {
  "json": (line) => { try { return JSON.parse(line); } catch (e) { return null; } },
  "text": (line) => line
};

module.exports.missingPropertiesTemplate = {
  "errorReason": "properties missing",
  "parser": "{parser}"
};

module.exports.syncHandleAll = (eventHandler, records) => { // proposed name change syncHandleDeliveryStreamEventRecords
  var result = { "records": [] };

  for (var record of records)
    appendRecords(record.recordId, syncHandleBlob(eventHandler, record.data), result);

  if (appSet.refresh.debug)
    app.log("SYNC OUTPUT", { "result": result }, app);

  return result;
};

function appendRecords(id, data, result) { // proposed name change appendDeliveryStreamEventRecord
  result.records.push({
    "recordId": id,
    "result": "Ok",
    "data": data.length > 0 ? Buffer.from(data.join("\n") + "\n").toString("base64") : ""
  });
}

function syncHandleBlob(eventHandler, data) {
  var result = [];

  prepToProcess(data).split("\n").forEach((line) => syncEventProcessor.handleLineOnCondition(line, eventHandler, result));

  return result;
}

function prepToProcess(data) {
  var decoded = Buffer.from(data, "base64"),
      decodedView = new Uint8Array(decoded);

  return (decodedView.slice(0, appSet.refresh.gzipHeaderLength).toString() === appSet.refresh.gzipHeader ? zlib.unzipSync(decoded) : decoded).toString();
}

module.exports.SyncEventHandler = class SyncEventHandler {
  #handlerCollection = new SyncHandlerCollection();
  #parsers = {};
  #stringHandlerCollection = new SyncHandlerCollection();
  #stringParsers = {};

  constructor(conf) {
    Object.entries(conf.byEventSource).forEach(([k, v]) => {
      this.#handlerCollection.add(v.recordFormats, k);
      this.#parsers[k] = (handlerCollection, obj, key) => handlerCollection.parse(obj, key);
    });

    Object.entries(conf.byRecordFormat).forEach(([k, v]) => {
      this.#handlerCollection.add(conf.byRecordFormat, v.eventSource);
      this.#parsers[v.eventSource] = (handlerCollection, obj, key) => handlerCollection.parse(obj, key);
      this.#stringHandlerCollection.add(conf.byRecordFormat, v.eventSource);
      this.#stringParsers[v.eventSource] = (handlerCollection, str) => handlerCollection.findMatch(str);
    });
  }

  handle(key, obj) {
    try {
      return this.#process(key, obj);
    } catch (e) {
      //if (e.message.indexOf("Cannot read properties of undefined") !== 0)
      if (e.message && e.message.indexOf(" is not a function") === -1)
        throw e;
      this.#parsers[key] = (junk1, obj, junk2) => syncEventProcessor.fallbackHandler(obj);
      return this.#process(key, obj);
    }
  }

  findMatch(str) {
    var match;

    Object.entries(this.#stringParsers).forEach(([k, v]) => {
      match = v(this.#stringHandlerCollection, str) ?? match;
    });

    return match;
  }

  #process(key, obj) {
    var result = this.#parsers[key](this.#handlerCollection, obj, key);

    result.parsedInput.interceptorMetadata = {
      "inputHandledAt": luxon.DateTime.now().setZone(appSet.refresh.localTimezone).toFormat(appSet.refresh.localDateTimeFormat),
      "config": appSet.refresh.cloneObject(appSet.configState)
    };

    return result;
  }
};

class SyncHandlerCollection {
  #handlers = {};

  add(conf, key) {
    this.#handlers[key] = new SyncEventHandlerImpl(conf, key);
  }

  parse(input, key) {
    return syncEventProcessor.parseInput(input, key, this.#handlers);
  }

  findMathch(str) {
    var match;

    Object.entries(this.#handlers).forEach(([k, v]) => {
      match = v.findMatch(str) ?? match;
    });

    return match;
  }
}

class SyncEventHandlerImpl {
  #confSection;
  #parsers;

  constructor(obj, section) {
    this.#confSection = section;
    this.#parsers = {};

    Object.entries(obj).forEach(([k, v]) => {
      if (!("eventSource" in v) || section === v.eventSource)
        this.#parsers[k] = {
          "parser": this.#adjustParser(app.formatParsers[v.type]),
          "formatName": k,
          "inputFormat": v
        };
    });
  }

  fileFormats(file) {
    return appSet.config.inputFormats.byEventSource[this.#confSection].fileFormatMapping[file];
  }

  parsers() {
    return this.#parsers;
  }

  #adjustParser(parser) {
    if (parser.parser)
      parser.parser = new RegExp("^" + parser.parser.toString().slice(1, -1));

    return parser;
  }

  findMatch(str) {
    var match;

    Object.entries(this.#parsers).forEach(([k, v]) => {
      if ((v.parser.parser ?? v.parser).test(str))
        match = {
          "parser": v.parser.parser ?? v.parser,
          "formatName": v.formatName,
          "inputFormat": v.inputFormat
        };
    });

    return match;
  }
}
