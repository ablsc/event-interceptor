"use strict";

var app = {
  currentExecution: null
};

module.exports.handler = (event, context, callback) => {
  var result = { "records": [] };

  app.currentExecution = { event: event, context: context };

  event.records.forEach((record, i) => {
    app.currentExecution.recordIndex = i;
    appendRecords(transform(record), result);
  });

  callback(null, result);
};

function appendRecords(record, result) {
  result.records.push({
    "recordId": record.recordId,
    "result": "Ok",
    "data": record.data.length > 0 ? Buffer.from(record.data.join("\n") + "\n").toString("base64") : ""
  });
}

function transform(record) {
  var result = { recordId: record.recordId, data: [] };

  Buffer.from(record.data, "base64").toString().split("\n").forEach((line, i) => handleLine(line, i, result.data));

  return result;
}

function handleLine(line, i, result) {
  app.currentExecution.subRecordIndex = i;

  try {
    var parsed = JSON.parse(line);
    if (permitTransform(parsed))
      console.log("transform");
  } catch (e) {
    result.push({
      "unparsable": line
    });
  }
}

// generated code begins here

function permitTransform(parsed) {
  var result;

  switch (app.currentExecution.event.deliveryStreamArn) {
    case '':
      result = eventToStreamMapping_XXX(parsed);
      break;
  }

  return result;
}

function eventToStreamMapping_XXX(parsed) {
  // use lexer to parse eventToStreamMapping expression and modify it to reference properties within object parsed
}

function performTransform(parsed) {
  var result;

  if (parsed.eventSource === "nginx") {
    if (parsed.c === "")
      a = b;
  } else if (parsed.eventSource === "haproxy") {
    if (parsed.c === "")
      a = b;
  }

  return result;
}

// now we need to base64 decode if base64EncodedLine exists