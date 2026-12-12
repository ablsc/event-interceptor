"use strict";

const NginxParser = require("nginxparser");
const cloneDeep = require("clone-deep");

module.exports.settings = {
  "config": null,
  "configState": {
    "loadedAt": null,
    "jsonSource": null,
    "configMD5": null,
    "repoCommitId": null,
    "versionId": null
  },
  "awsSdkConfig": {
    "retryDelayOptions": {
      "customBackoff": function (retryCount, err) {
                         if (retryCount === 0) return 0;
                         if (retryCount > 5) return -1;
                         return 100 * Math.pow(1.5, retryCount - 1);
                       }
    },
    "httpOptions": {
      "connectTimeout": isNaN(parseInt(process.env["HTTP_CONNECT_TIMEOUT"])) ? 1000 : parseInt(process.env["HTTP_CONNECT_TIMEOUT"]),
      "timeout": isNaN(parseInt(process.env["HTTP_TIMEOUT"])) ? 3000 : parseInt(process.env["HTTP_TIMEOUT"])
    },
    "sslEnabled": true
  },
  "ajv": {
    "module": "ajv/dist/2019",
    "options": {
      "allErrors": true,
      "strictTuples": false
    }
  },
  "resources": {
    "js": {
      "asyncEventHandlers": "./custom/async-event-handlers.js",
      "syncEventHandlers": "./custom/sync-event-handlers.js",
      "expressionEngine": "./custom/expression-engine.js",
      "propertySplitter": "./custom/property-name-splitter.js",
      "configHandler": "./custom/configuration.js",
      "spacer": "./custom/spacer.js",
      "syncEventProcessor": "./custom/sync-event-processor.js"
    },
    "json": {
      "configuration": "./custom/configuration.json",
      "rootSchema": "./custom/schemas/event-interceptor.json",
      "defsSchema": "./custom/schemas/event-interceptor-defs.json"
    }
  },
  "refresh": {
    "eventSourcePropertyName": process.env["EVENT_SOURCE_PROPERTY_NAME"] ?? "eventSource",
    "complexPropertyName": process.env["COMPLEX_PROPERTY_NAME"] ?? "messageInfo",
    "asyncProcessing": (process.env["ASYNC_PROCESSING"] ?? "false").toLowerCase() === "true",
    "configReloadFrequency": isNaN(parseInt(process.env["CONFIG_RELOAD_FREQUENCY"])) ? 300000 : parseInt(process.env["CONFIG_RELOAD_FREQUENCY"]),
    "recordsToQueue": isNaN(parseInt(process.env["RECORDS_TO_QUEUE"])) ? 1 : parseInt(process.env["RECORDS_TO_QUEUE"]),
    "cacheExpressions": (process.env["CACHE_EXPRESSIONS"] ?? "false").toLowerCase() === "true",
    "cacheTemplates": (process.env["CACHE_TEMPLATES"] ?? "false").toLowerCase() === "true",
    "localTimezone": process.env["LOCAL_TIMEZONE"] ?? "America/New_York",
    "localDateTimeFormat": process.env["LOCAL_DATETIME_FORMAT"] ?? "yyyy-MM-dd'T'HH:mm:ssZZ",
    "standardizedTimezone": process.env["STANDARDIZED_TIMEZONE"] ?? "UTC",
    "standardizedDateTimeFormat": process.env["STANDARDIZED_DATETIME_FORMAT"] ?? "yyyy-MM-dd HH:mm:ss",
    "parseEmptyLines": (process.env["PARSE_EMPTY_LINES"] ?? "false").toLowerCase() === "true",
    "configBucket": process.env["CONFIG_BUCKET"],
    "configKey": process.env["CONFIG_KEY"],
    "configVersion": process.env["CONFIG_VERSION"],
    "logChunkSize": process.env["LOG_CHUNK_SIZE"] ?? 1024,
    "base64EncodeLogs": (process.env["BASE64_ENCODE_LOGS"] ?? "false") === "true",
    "debug": (process.env["DEBUG"] ?? "false").toLowerCase() === "true",
    "cloneObject": (process.env["FULL_CLONE"] ?? "false").toLowerCase() === "true" ? cloneDeep : (arg) => Object.assign({}, arg),
    "combineExpressions": (process.env["COMBINE_EXPRESSIONS"] ?? "false").toLowerCase() === "true",
    "gzipHeader": process.env["GZIP_HEADER"] ?? "31,139,8,0,0,0,0,0,0,3",
    "gzipHeaderLength": (process.env["GZIP_HEADER"] ?? "31,139,8,0,0,0,0,0,0,3").split(",").length,
    "cleanseResult": (process.env["CLEANSE_RESULT"] ?? "true") === "true",
    "configFallback": (process.env["CONFIG_FALLBACK"] ?? "true") === "true"
  }
};

module.exports.asyncHandler = (eventHandler, records, handleAll, callback) => { handleAll(eventHandler, records, callback); };

module.exports.syncHandler = (eventHandler, records, handleAll, callback) => { callback(null, handleAll(eventHandler, records)); };

module.exports.formatParsers = {
  "regular expression": (v) => new RegExp(v.format),
  "nginx format definition": (v) => new NginxParser(v.format)
};

module.exports.parserMappingByType = {
  "regular expression": "toJSString(parser)",
  "nginx format definition": "toJSString(parser.parser)"
};

module.exports.parserLambdaByType = {
  "regular expression": (parsedEventRecord, eventRecord, parser) => { parsedEventRecord.properties = (eventRecord.match(parser.parser) ?? {}).groups; },
  "nginx format definition": (parsedEventRecord, eventRecord, parser) => {
    parser.parser.parseLine(eventRecord, (data) => { parsedEventRecord.properties = data; });
  }
};

module.exports.trxMetaInfo = (app, luxon) => {
  return {
    "timestamp": luxon.DateTime.now().setZone(app.settings.refresh.standardizedTimezone).toFormat(app.settings.refresh.standardizedDateTimeFormat),
    "awsRequestId": app.currentExecution.context.awsRequestId,
    "config": app.settings.refresh.cloneObject(app.settings.configState)
  }
};

// logging may be more neatly implemented using a class as the app object would be a member of the logger object whereas prefix and obj
// would be passed in as parameters each time a log entry is to be generated and that's not even considering the move away from logging
// to CloudWatch and instead using Kinesis and OpenSearch

module.exports.log = (prefix, obj, app) => {
  logString(JSON.stringify({ [prefix]: prepareValue(typeof(obj) === "undefined" ? "undefined" : JSON.stringify(obj), app) }), app);
};

function logString(message, app) {
  for (var i = 0; i < message.length; i += app.settings.refresh.logChunkSize)
    console.log(message.substr(i, i + app.settings.refresh.logChunkSize));
}

function prepareValue(str, app) {
  return app.settings.refresh.base64EncodeLogs ? Buffer.from(str).toString("base64") : str;
}
