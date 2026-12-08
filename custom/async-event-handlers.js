"use strict";

const asyncMod = require("async");
const zlib = require("zlib");

var app,
    appSet,
    syncEventProcessor,
    properties;

module.exports.setApp = (v) => { app = v; };
module.exports.setProperties = (v) => { properties = v; };

module.exports.init = (argSEP) => {
  appSet = app.settings;
  syncEventProcessor = argSEP;
};

module.exports.asyncHandleAll = (eventHandler, records, cb) => {
  var result = { "records": [] };

  asyncMod.eachLimit(records, 1, (record, cb) => {
    asyncHandleBlob(eventHandler, record.data, (data) => { appendRecords(record.recordId, data, result); cb(); });
  }, () => returnResult(result, cb));
};

function appendRecords(id, data, result) {
  result.records.push({
    "recordId": id,
    "result": "Ok",
    "data": Buffer.from(data.join("\n") + "\n").toString("base64")
  });
}

function returnResult(result, cb) {
  if (appSet.refresh.debug)
    app.log("ASYNC OUTPUT", { "result": result }, app);

  cb(null, result);
}

function asyncHandleBlob(eventHandler, data, cb) {
  var result = [];

  asyncMod.eachLimit(prepToProcess(data).split("\n"), appSet.refresh.recordsToQueue, (line, cb) => { syncEventProcessor.handleLineOnCondition(line, eventHandler, result); cb(); }, () => cb(result));
}

function prepToProcess(data) {
  var decoded = Buffer.from(data, "base64"),
      decodedView = new Uint8Array(decoded);

  return (decodedView.slice(0, appSet.refresh.gzipHeaderLength).toString() === appSet.refresh.gzipHeader ? zlib.unzipSync(decoded) : decoded).toString();
}
