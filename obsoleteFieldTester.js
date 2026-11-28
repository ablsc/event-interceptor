"use strict";

const AWS = require("aws-sdk");
const path = require("path");

const lambdaTimeout = 60000;

const lf = new AWS.Lambda({ retryDelayOptions: {
    customBackoff: function (retryCount, err) {
       if (retryCount == 0) return 0;
       if (retryCount > 5) return -1;
       return 100 * Math.pow(1.5, retryCount - 1);
    }
 },
 httpOptions: { connectTimeout: 1000, timeout: lambdaTimeout } });

const s3 = new AWS.S3({ retryDelayOptions: {
    customBackoff: function (retryCount, err) {
       if (retryCount == 0) return 0;
       if (retryCount > 5) return -1;
       return 100 * Math.pow(1.5, retryCount - 1);
    }
 },
 httpOptions: { connectTimeout: 1000, timeout: 3000 } });

// vvv specific to universal logging firehose transformer vvv
const stringifiedJSONProperties = [
  "messageInfo"
];
// ^^^ specific to universal logging firehose transformer ^^^

exports.handler = function(event, context, callback) {
  var obj = {
    "lambdas": {
      "A": { "lambda": process.env.LAMBDA_A, "response": null, "rawResponse": null, "tries": 0 },
      "B": { "lambda": process.env.LAMBDA_B, "response": null, "rawResponse": null, "tries": 0 }
    },
    "input": {
      "event": event,
      "context": context,
      "callback": callback
    },
    "output": {
      "bucket": process.env.BUCKET,
      "prefix": process.env.PREFIX ?? "",
      "fallbackResponse": { "records": [] } // <<< specific to universal logging firehose transformer
    },
    "maxTries": 0,
    "respondWith": "A",
    "exactMatch": true
  };

  if (typeof(process.env.LAMBDA_A) !== "string" || process.env.LAMBDA_A.length === 0 ||
      typeof(process.env.LAMBDA_B) !== "string" || process.env.LAMBDA_B.length === 0 ||
      typeof(process.env.BUCKET) !== "string" || process.env.BUCKET.length === 0) {
    callback(Error("Setting the environment variables LAMBDA_A, LAMBDA_B & BUCKET is required"));
  } else {
    Object.keys(obj.lambdas).forEach((k) => {
      invokeLambda(obj, k, awaitReponses);
    });
  }
};

function invokeLambda(obj, instance, cb) {
  if ((obj.maxTries > 0 && obj.lambdas[instance].tries >= obj.maxTries) || obj.input.context.getRemainingTimeInMillis() < lambdaTimeout + 5000) {
    reportResponses(obj, "tries-maxed-out");
    if (obj.lambdas[obj.respondWith].response) {
      obj.input.callback(null, obj.lambdas[obj.respondWith].response);
    } else {
      if (instance === obj.respondWith) logEvent(obj, `${obj.respondWith}-call-failed`);
      obj.input.callback(null, obj.output.fallbackResponse); // not brilliant but we've tried getting a good response and repeatedly failed :-(
    }
  } else {
    var args = {
      FunctionName: obj.lambdas[instance].lambda,
      InvocationType: "RequestResponse",
      LogType: "None",
      Payload: JSON.stringify(obj.input.event)
    };

    lf.invoke(args, function (err, data) {
      obj.lambdas[instance].tries++;
      if (err || data.StatusCode !== 200 || typeof(data.FunctionError) !== "undefined") {
        invokeLambda(obj, instance, cb);
      } else {
        obj.lambdas[instance].rawResponse = Buffer.from(data.Payload).toString();
        obj.lambdas[instance].response = JSON.parse(obj.lambdas[instance].rawResponse);
        cb(obj);
      }
    });
  }
}

function awaitReponses(obj) {
  var replied = 0,
      lambdas = Object.values(obj.lambdas);

  lambdas.forEach((v) => {
    replied += (v.response === null ? 0 : 1);
  });

  if (replied === lambdas.length) {
    try {
      logProductionResponse(obj, "production-response"); // Produces a lot of S3 objects, one for every time this lambda is executed. Yuck but it guarantees we don't lose any event data.
      if (!compareResponses(obj)) reportResponses(obj);
    } catch (e) {
      obj.lambdas["EXCEPTION"] = { "lambda": "exception", "rawResponse": JSON.stringify({ message: e.message, stack: e.stack }) };
      reportResponses(obj, "error");
    }
    obj.input.callback(null, obj.lambdas[obj.respondWith].response);
  }
}

// vvv specific to universal logging firehose transformer vvv
function compareResponses(obj) {
  var lambdas = Object.values(obj.lambdas),
      similiar = true;

  for (var i = 1; i < lambdas.length && similiar; i++)
    similiar &= (lambdas[0].rawResponse === lambdas[i].rawResponse);
  if (similiar) return true;

  for (var i = 1; i < lambdas.length && similiar; i++)
    similiar &= (lambdas[0].response.records.length === lambdas[i].response.records.length);
  if (!similiar) return false;

  for (var i = 1; i < lambdas.length && similiar; i++)
    similiar &= compareTwoResponses(obj.exactMatch, lambdas[0].response, lambdas[i].response);

  return similiar;
}

function compareTwoResponses(exactMatch, responseA, responseO) {
  if (responseA.recordId !== responseO.recordId) return false;
  if (responseA.result !== responseO.result) return false;
  
  var jsonListA = Buffer.from(responseA.data, "base64").split("\n"),
      jsonListO = Buffer.from(responseO.data, "base64").split("\n");

  if (jsonListA.length !== jsonListO.length) return false;

  var similiar = true;

  for (var i = 0; i < jsonListA.length && similiar; i++) {
    similiar &= topLevelDiff(JSON.parse(jsonListA[i]), JSON.parse(jsonListO[i]));
    if (similiar && exactMatch) similiar &= topLevelDiff(JSON.parse(jsonListO[i]), JSON.parse(jsonListA[i]));
  }

  return similiar;
}

function topLevelDiff(jsonL, jsonR) {
  var similiar = true,
      keys = Object.keys(jsonL);

  for (var i = 0; i < keys.length && similiar; i++)
    if (typeof(jsonL[keys[i]]) === "string" || typeof(jsonL[keys[i]]) === "number" || typeof(jsonL[keys[i]]) === "boolean" || jsonL[keys[i]] === null) {
      similiar &= (jsonL[keys[i]] === jsonR[keys[i]]);
      if (!similiar && stringifiedJSONProperties.includes(keys[i])) similiar = fullDepthDiff(JSON.parse(jsonL[keys[i]]), JSON.parse(jsonR[keys[i]]));
    }

  return similiar;
}

function fullDepthDiff(jsonL, jsonR) {
  var similiar = true,
      keys = Object.keys(jsonL);

  for (var i = 0; i < keys.length && similiar; i++)
    if (typeof(jsonL[keys[i]]) === "object") {
      similiar &= (typeof(jsonR[keys[i]]) === "object") && fullDepthDiff(jsonL[keys[i]], jsonR[keys[i]]);
    } else {
      similiar &= (typeof(jsonR[keys[i]]) !== "object") && (jsonL[keys[i]] === jsonR[keys[i]]);
    }

  return similiar;
}
// ^^^ specific to universal logging firehose transformer ^^^

function reportResponses(obj, extraPrefix) {
  extraPrefix = extraPrefix ?? "";

  Object.values(obj.lambdas).forEach((v) => {
    s3.putObject({
      Bucket: obj.output.bucket,
      Key: path.join(obj.output.prefix, extraPrefix, `${Date.now()}.${v.lambda}.${obj.input.context.awsRequestId}`),
      ServerSideEncryption: "AES256",
      ContentType: "application/json",
      Body: v.rawResponse ?? ""
    }, function (err, data) {
      if (err)
        console.error(err);
    });
  });
}

function logEvent(obj, extraPrefix) {
  extraPrefix = extraPrefix ?? "";

  s3.putObject({
    Bucket: obj.output.bucket,
    Key: path.join(obj.output.prefix, extraPrefix, `${Date.now()}.${obj.input.context.awsRequestId}`),
    ServerSideEncryption: "AES256",
    ContentType: "application/json",
    Body: JSON.stringify(obj.input.event)
  }, function (err, data) {
    if (err)
      console.error(err);
  });
}

function logProductionResponse(obj, extraPrefix) {
  extraPrefix = extraPrefix ?? "";

  s3.putObject({
    Bucket: obj.output.bucket,
    Key: path.join(obj.output.prefix, extraPrefix, `${Date.now()}.${obj.input.context.awsRequestId}`),
    ServerSideEncryption: "AES256",
    ContentType: "application/json",
    Body: obj.lambdas[obj.respondWith].rawResponse
  }, function (err, data) {
    if (err)
      console.error(err);
  });
}