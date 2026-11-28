"use strict";

const NginxParser = require("nginxparser");
const zlib = require("zlib");

var app,
    appSet,
    luxon,
    syncRecordProcessor,
    properties;

module.exports.setProperties = (v) => { properties = v; };

module.exports.init = (argApp, argLuxon, argSRP) => {
  app = argApp;
  appSet = argApp.settings;
  luxon = argLuxon;
  syncRecordProcessor = argSRP;
};

const handlers = {
  "nginx": (v) => v.type === "regular expression" ? new RegExp(v.format) : new NginxParser(v.format),
  "haproxy": (v) => new RegExp(v.format)
};

module.exports.handlers = handlers;

module.exports.lineParsers = {
  "json": (line) => { try { return JSON.parse(line); } catch (e) { return null; } }
};

module.exports.missingPropertiesTemplate = {
  "errorReason": "properties missing",
  "parser": "{parser}"
};

module.exports.parserMappingByType = {
  "regular expression": "toJSString(parser)",
  "nginx format definition": "toJSString(parser.parser)"
};

module.exports.parserLambdaByType = {
  "regular expression": (parsedLogEntry, logEntry, parser) => { parsedLogEntry.properties = (logEntry.match(parser.parser) ?? {}).groups; },
  "nginx format definition": (parsedLogEntry, logEntry, parser) => {
    parser.parser.parseLine(logEntry, (data) => { parsedLogEntry.properties = data; });
  }
};

module.exports.syncHandleAll = (logHandler, records) => { // proposed name change syncHandleDeliveryStreamEventRecords
  var result = { "records": [] };

  for (var record of records)
    appendRecords(record.recordId, syncHandleBlob(logHandler, record.data), result);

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

// untested, this is intended to enable this lambda being used by Kinesis Data Stream EventBridge pipeline's
// unlike syncHandleDeliveryStreamEventRecords (which returns results to the DeliveryStream),
// syncHandleEventBridgePipelineEventRecord's results are returned to the EventBridge Pipeline but since the
// Pipeline is a one way flow the results don't reach the Data Stream
module.exports.syncHandleEventBridgePipelineEventRecords = (logHandler, records) => {
  var result = [];

  for (var record of records)
    addEventBridgePipelineEventRecord(record, syncHandleBlob(logHandler, record.data), result);

  if (appSet.refresh.debug)
    app.log("SYNC OUTPUT ", { "result": result }, app);

  return result;
};

function addEventBridgePipelineEventRecord(record, data, result) {
  var recordClone = appSet.cloneObject(record);
  recordClone.data = data.length > 0 ? Buffer.from(data.join("\n") + "\n").toString("base64") : "";
  result.push(recordClone);
}

function syncHandleBlob(logHandler, data) {
  var result = [];

  prepToProcess(data).split("\n").forEach((line) => syncRecordProcessor.handleLineOnCondition(line, logHandler, result));

  return result;
}

function prepToProcess(data) {
  var decoded = Buffer.from(data, "base64"),
      decodedView = new Uint8Array(decoded);

  return (decodedView.slice(0, appSet.refresh.gzipHeaderLength).toString() === appSet.refresh.gzipHeader ? zlib.unzipSync(decoded) : decoded).toString();
}

module.exports.SyncLogHandler = class SyncLogHandler {
  #handlerCollection = new SyncHandlerCollection();
  #parsers = {};

  constructor(conf) {
    Object.entries(handlers).forEach(([k, v]) => {
      this.#handlerCollection.add(conf, k, v);
      this.#parsers[k] = (handlerCollection, obj, key) => handlerCollection.parse(obj, key);
    });
  }

  handle(key, obj) {
    try {
      return this.#process(key, obj);
    } catch (e) {
      //if (e.message.indexOf("Cannot read properties of undefined") !== 0)
      if (e.message && e.message.indexOf(" is not a function") === -1)
        throw e;
      this.#parsers[key] = (junk1, obj, junk2) => syncRecordProcessor.fallbackHandler(obj);
      return this.#process(key, obj);
    }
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

  add(conf, key, value) {
    this.#handlers[key] = new SyncLogHandlerImpl(conf, key, value);
  }

  parse(input, key) {
    return syncRecordProcessor.parseInput(input, key, this.#handlers);
  }
}

class SyncLogHandlerImpl {
  #confSection;
  #parsers;

  constructor(obj, section, parser) {
    this.#confSection = section;
    this.#parsers = {};

    Object.entries(obj[section].logFormats).forEach(([k, v]) => {
      this.#parsers[k] = {
        "parser": this.#adjustParser(parser(v)),
        "type": v.type,
        "formatName": k
      };
    });
  }

  fileFormats(file) {
    return appSet.config.inputFormats[this.#confSection].fileFormatMapping[file];
  }

  parsers() {
    return this.#parsers;
  }

  #adjustParser(parser) {
    if (parser.parser)
      parser.parser = new RegExp("^" + parser.parser.toString().slice(1, -1));

    return parser;
  }
}