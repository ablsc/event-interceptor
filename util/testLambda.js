"use strict";

const lambda = require("../index.js"),
      app = require((process.env["APP_SETUP"] ?? "../custom/app.js"));

var context = {
      getRemainingTimeInMillis: () => 900000,
      done: () => {},
      succeed: () => {},
      fail: () => {},
      functionName: "some-lambda-name",
      functionVersion: "$LATEST",
      invokedFunctionArn: "arn:aws:lambda::123456789012:function:some-lambda-name",
      memoryLimitInMB: "0",
      awsRequestId: "12345678-9012-3456-1234-567890123456",
      logGroupName: "/aws/lambda/some-lambda-name",
      logStreamName: "1970/01/01/[$LATEST]12345678901234567890123456789012",
      identity: undefined,
      clientContext: undefined,
      callbackWaitsForEmptyEventLoop: true
    },
    callback = (error, result) => {
      if (result) {
        var json;
        result.records.forEach((record) => {
          if (record.result === "Ok") {
            var elements = Buffer.from(record.data, "base64").toString().split("\n");
            elements.forEach((elem, index) => {
              if (elem.length == 0 && elements.length - 1 < index) throw Error("Blank line");
              if (elem.length > 0) {
                try {
                  json = JSON.parse(elem);
                } catch (e) {
                  throw Error(`Invalid JSON: ${elem}`);
                }
                if (json[app.settings.refresh.complexPropertyName] === undefined) throw Error(`JSON: ${elem} does not include property messageInfo - ${record.recordId}`);
                if (json.timestamp === undefined) throw Error(`JSON: ${elem} does not include property timestamp - ${record.recordId}`);
              }
            });
          }
        });
      } else if (error) {
        console.log(`error: ${error}`);
      }
    },
    events = [
      "./event-test0.json",
      "./event-test1.json"
    ];

events.forEach((event) => {
  lambda.handler(require(event), context, callback);
});
