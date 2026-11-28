"use strict";

const AWS = require("aws-sdk");
const zlib = require("zlib");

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

module.exports.handler = (event, context, callback) => {
  var obj = {
    "lambdas": {
      "PRODUCTION": { "lambda": process.env.PRODUCTION_LAMBDA, "response" : null, "invocationType": "RequestResponse", "okStatusCode": 200, "tries": 0 },
      "AGENT": { "lambda": process.env.AGENT_LAMBDA, "response": null, "invocationType": "Event", "okStatusCode": 202, "tries": 0 }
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
    "maxTries": 0
  };

  if (typeof(process.env.PRODUCTION_LAMBDA) !== "string" || process.env.PRODUCTION_LAMBDA.length === 0 ||
      typeof(process.env.AGENT_LAMBDA) !== "string" || process.env.AGENT_LAMBDA.length === 0 ||
      typeof(process.env.BUCKET) !== "string" || process.env.BUCKET.length === 0) {
    callback(Error("Setting the environment variables PRODUCTION_LAMBDA, AGENT_LAMBDA & BUCKET is required"));
  } else {
    invokeLambda(obj, "PRODUCTION", obj.input.event, handleProductionReponse);
  }
};

function invokeLambda(obj, instance, payload, cb) {
  if ((obj.maxTries > 0 && obj.lambdas[instance].tries >= obj.maxTries) || obj.input.context.getRemainingTimeInMillis() < lambdaTimeout + 5000) {
    if (instance === "PRODUCTION") {
      logEvent(obj, "production-call-failed");
      obj.input.callback(null, obj.output.fallbackResponse); // not brilliant but we've tried getting a good response and repeatedly failed :-(
    } else {
      closeUp(obj);
    }
  } else {
    var args = {
      FunctionName: obj.lambdas[instance].lambda,
      InvocationType: obj.lambdas[instance].invocationType,
      LogType: "None",
      Payload: JSON.stringify(payload)
    };

    lf.invoke(args, function (err, data) {
      obj.lambdas[instance].tries++;
      if (err || data.StatusCode !== obj.lambdas[instance].okStatusCode || typeof(data.FunctionError) !== "undefined") {
        invokeLambda(obj, instance, payload, cb);
      } else {
        obj.lambdas[instance].rawResponse = Buffer.from(data.Payload).toString();
        cb(obj);
      }
    });
  }
}

function handleProductionReponse(obj) {
  var data = zlib.gzipSync(JSON.stringify({ "event": obj.input.event, "rawResponse": obj.lambdas["PRODUCTION"].rawResponse })).toString();

  invokeLambda(obj, "AGENT", { "data": Buffer.from(data).toString("base64") }, closeUp);
}

function closeUp(obj) {
  obj.input.callback(null, JSON.parse(obj.lambdas["PRODUCTION"].response));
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