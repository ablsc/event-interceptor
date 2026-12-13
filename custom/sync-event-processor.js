"use strict";

const parse = require("json-templates");
const path = require("path");

var app,
    appSet,
    luxon,
    exprEng,
    eventHandlers,
    eventHandler,
    splitProperties,
    evaluateNamesSync,
    properties,
    templateCache = {};

module.exports.clearCache = () => { templateCache = {}; };

module.exports.setApp = (v) => { app = v; };
module.exports.setProperties = (v) => { properties = v; };
module.exports.setEventHandler = (v) => { eventHandler = v; };

module.exports.init = (argLuxon, argEE, argEH) => {
  appSet = app.settings;
  luxon = argLuxon;
  exprEng = argEE;
  eventHandlers = argEH;

  var ps = require("./" + path.basename(appSet.resources.js.propertySplitter));
  splitProperties = ps.splitProperties;
  evaluateNamesSync = ps.evaluateNamesSync;
};

module.exports.handleLineOnCondition = handleLineOnCondition;
module.exports.parseInput = parseInput;
module.exports.fallbackHandler = fallbackHandler;

class LineParser {
  #line;
  #parsedLine = null;

  constructor(line) {
    this.#line = line;
  }

  getLine() {
    return this.#line;
  }

  getParsedLine() {
    return this.#parsedLine;
  }

  isParsable() {
    for (var keys = Object.keys(eventHandlers.lineParsers), i = 0; i < keys.length && !this.#parsedLine; i++)
      this.#parsedLine = eventHandlers.lineParsers[keys[i]](this.#line);

    return this.#parsedLine !== null;
  }
}

function handleLineOnCondition(line, result) {
  if (line.length > 0 || appSet.refresh.parseEmptyLines) {
    var transformation = handleParsedLine(new LineParser(line));
    if (transformation) result.push(transformation);
  }
}

function handleParsedLine(parser) {
  var result = {};

  if (parser.isParsable()) {
    if (permitTransform(parser))
      result = transformParsedLine(parser);
  } else {
    // Decide what is to be done
    //
    // 1. Should data make it through to Firehose?
    // - allow unparsable line to pass along through to Firehose
    // - do not pass along through unparsable line to Firehose
    //
    // 2. Do we log or bring this to someone's attention?
    // - log to cloudwatch that this unparsable content was encountered
    // - send a Slack alert
    // - fire off a PagerDuty alarm
    //
    // 3. If call to Slack or PagerDuty failed do we log this?
    // - log to cloudwatch that attempt to raise alert/alarm failed
    //
    // 4. Perform condition-action processing?
    result = {
      "unparsable": parser.getLine(),
      ...app.trxMetaInfo(app, luxon)
    };
  }

  if (appSet.refresh.cleanseResult) result = cleanse(result);

  return Object.keys(result).length > 0 ? JSON.stringify(result) : null;
}

function permitTransform(parser) {
  var arn = app.currentExecution.event.deliveryStreamArn,
      typedExpression = appSet.config.eventToStreamMapping[arn],
      obj;

/*
  if (typeof(parser.getParsedLine()) === "string") {
    obj = {};
    obj.eventSource = eventHandler.findMatch(parser.getParsedLine()).eventSource;
  }
*/

  return !typedExpression || exprEng.evaluateSync(typedExpression, obj ?? parser.getParsedLine());
}

function cleanse(obj) {
  delete obj.unparsable;
  delete obj.errorProcessing;
  delete obj.errorMessage;
  delete obj.errorStack;
  delete obj.interceptorMetadata;
  delete obj.awsRequestId;
  delete obj.config;

  return obj;
}

function transformParsedLine(parser) {
  var processed,
      result = parser.getParsedLine();

  try {
    if ((appSet.config.inputFormats.byEventSource[result[appSet.refresh.eventSourcePropertyName]] ?? {}).passThrough) {
      
    // whatever use of a rules engine goes in the else below will need to be place here too
    } else {
      var eventSource = typeof(result) === "object" ? result[appSet.refresh.eventSourcePropertyName] : eventHandler.findMatch(result).eventSource;
      processed = eventHandler.handle(eventSource, result);

    // Calling the condition-action will likely be right before the return statement for this function and not here
    //
    // hook for condition-action processing
    //
    // what to pass to condition-action engine
    // - pre-transformed record (don't know how this would be used, but don't constrain condition composer by our lack of imagination)
    // - post-transformed record

    // Include the condition-action engine in the interceptor or pass record for evaluation via SQS
    //
    // Together
    // Pros
    // - action can include: do not include record in Universal Logging
    //
    // Cons
    // - if evaluation processing fails it is possible records fail to make it through to Universal Logging
    //
    // to avoid the con we can use the following approach
    //
    // try {
    //   const ConAct = require("...JS FILE...");
    //   new ConAct.startEngine().evaluateAndAct(parser.getParsedLine(), result);
    // } catch (e) {
    //   ...LOG EXCEPTION...
    // }
    //
    // What this accomplishes is all the javascript implementing the condition-action engine is in a separate JS file so
    // any basic syntax errors and failures loading a module will not occur at parse or initialization of this script that
    // makes use of the condition-action engine. Instead the failure occurs at the time of executing these statements.
    //
    // Separate
    // Pros
    // - if evaluation processing fails message remains on SQS and will be consumed later
    //
    // Cons
    // - action can not stop record being included in Universal Logging (without hanging this lambda waiting on SQS record being processed, or re-design!)
    //
    // A re-design to consider, instead of feeding to Firehose instead use SQS where the SQS consumer has the task of feeding to Firehose.
    // The benefit of this is that we gain the resilience of SQS
    //
    // The idea of a re-design is all well and good but there's existing implementations that feed directly to Firehose so to intercept all submissions
    // (right now) will need to do it via the Firehose lambda transformer

      result = transformToOutputFormat(processed);
      
      // place rules engine before and after transformation?
    }

    if (filterOutput(result)) result = {};
  } catch (e) {
    if (appSet.refresh.debug)
      console.error({ "errorProcessing": parser.getLine(), "e": e });
    result = {
      "errorProcessing": parser.getLine(),
      "errorMessage": e.message,
      "errorStack": e.stack,
      ...app.trxMetaInfo(app, luxon)
    };
  }

  return result;
}

function filterOutput(obj) {
  return exprEng.evaluateByJexlSync(appSet.config.outputFilters[obj[appSet.refresh.eventSourcePropertyName]] ?? "false", obj);
}

function parseInput(input, key, handlers) {
  return (typeof(input) === "object" ? parseObjectInput : parseStringInput)(input, key, handlers);
}

function parseObjectInput(input, key, handlers) {
  return buildOutputFromObject(input, performObjectParse(input, handlers[key], (input[appSet.refresh.complexPropertyName].unencodedLine ?? Buffer.from(input[appSet.refresh.complexPropertyName].base64EncodedLine, "base64").toString()).replace(/\n$/, "")));
}

function parseStringInput(input, key, handlers) {
  var handler = eventHandler.findMatch(input); // at some point should avoid this second use of findMatch

  return buildOutputFromString(performStringParse(input, handler.parser), handler.inputFormat.eventRecordName, handler.formatName);
}

function fallbackHandler(obj) {
  var output = appSet.refresh.cloneObject(obj),
      ioObj = { "input": obj, "initialOutput": obj },
      fallback = appSet.config.inputFallback.eventSource[obj[appSet.refresh.eventSourcePropertyName]] ?? appSet.config.inputFallback.default;

  fallback.transforms.forEach((elem) => performActionOnCondition(elem, ioObj, output));

  // place rules engine before and after transformation?

  return { "parsedInput": output, "inputFormat": null };
}

function performObjectParse(input, handler, eventRecord) {
  var parsedEventRecord = { "line": eventRecord },
      parsers = handler.parsers(),
      fileFormats = handler.fileFormats(input[appSet.refresh.complexPropertyName].srcLogFile);

  for (var i = 0, format; format = fileFormats[i], i < fileFormats.length && !parsedEventRecord.format; i++)
    if (executeParse(parsedEventRecord, eventRecord, parsers[format]) && i === fileFormats.length - 1 || setRecordFormat(parsedEventRecord, input, format))
      parsedEventRecord.format = format;

  if (appSet.refresh.debug)
    logFailedParse(parsedEventRecord, fileFormats, parsers);

  return parsedEventRecord;
}

function performStringParse(input, parser) {
  var parsedEventRecord = { "line": input };

  app.parserLambdaByType[parser.inputFormat.type](parsedEventRecord, input, parser);

  return parsedEventRecord;
}

function executeParse(parsedEventRecord, eventRecord, parser) {
  try {
    app.parserLambdaByType[parser.inputFormat.type](parsedEventRecord, eventRecord, parser);
  } catch (e) {
    console.error({ "errorReason": "unknown format type", "format": parser.formatName, "type": parser.inputFormat.type });
  }

  return true;
}

function setRecordFormat(parsedEventRecord, input, format) {
  if (!parsedEventRecord.hasOwnProperty("properties"))
    return false;
  var inputFormat = appSet.config.inputFormats.byEventSource[input[appSet.refresh.eventSourcePropertyName]].recordFormats[format];

  return exprEng.evaluateByJexlSync(inputFormat.confirmMatch, { [inputFormat.eventRecordName]: parsedEventRecord });
}

function logFailedParse(parsedEventRecord, fileFormats, parsers) {
  if (!parsedEventRecord.hasOwnProperty("properties")) {
    for (var i = 0, parser; parser = parsers[fileFormats[i]], i < fileFormats.length; i++)
      console.error(buildMissingPropertiesObject(parser));
    console.error({ "errorReason": "properties missing", "parsedEventRecord": parsedEventRecord });
  }
}

function buildMissingPropertiesObject(parser) {
  var result = { "errorReason": "properties missing and unknown format type", "format": parser.formatName, "type": parser.inputFormat.type };

  if (app.parserMappingByType.hasOwnProperty(parser.inputFormat.type))
    result = parse(eventHandlers.missingPropertiesTemplate)({ "parser": exprEng.evaluateByJexlSync(app.parserMappingByType[parser.inputFormat.type], parser) });

  return result;
}

function buildOutputFromObject(input, parsedEventRecord) {
  var parsedInput = appSet.refresh.cloneObject(input),
      inputFormat = appSet.config.inputFormats.byEventSource[input[appSet.refresh.eventSourcePropertyName]].recordFormats[parsedEventRecord.format];

  delete parsedInput[appSet.refresh.complexPropertyName].unencodedLine;
  delete parsedInput[appSet.refresh.complexPropertyName].base64EncodedLine;
  parsedInput[inputFormat.eventRecordName] = parsedEventRecord;

  return { "parsedInput": parsedInput, "inputFormat": inputFormat };
}

function buildOutputFromString(parsedEventRecord, eventRecordName, formatName) {
  return {
    "parsedInput": {
      [eventRecordName]: parsedEventRecord
    },
    "inputFormat": formatName
  };
}

function transformToOutputFormat(result) {
  var obj = result.parsedInput;

  if (result.inputFormat) {
    var outputFormats = appSet.config.outputFormats[obj[appSet.refresh.eventSourcePropertyName]],
        obj = getTemplate(result, obj[result.inputFormat.eventRecordName], outputFormats),
        metadata = obj.interceptorMetadata;

    delete obj.interceptorMetadata;

    (obj = postOperations(compileTemplate(parse, obj.template, obj.stringifiedTemplate)(buildContext(result, obj)), outputFormats, result)).interceptorMetadata = metadata;
  }

  return obj;
}

function buildContext(result, jexlContext) {
  var context = {};

  Object.entries(result.inputFormat.recordToOutputMapping).forEach(([k, v]) => {
    context[k] = exprEng.evaluateByJexlSync(v, jexlContext);
  });

  return context;
}

function compileTemplate(parse, template, stringifiedTemplate) {
  var result = templateCache[stringifiedTemplate];

  if (!templateCache.hasOwnProperty(stringifiedTemplate)) {
    result = parse(template);
    if (appSet.refresh.cacheTemplates && stringifiedTemplate)
      templateCache[stringifiedTemplate] = result;
  }

  return result;
}

function getTemplate(result, eventRecord, outputFormats) {
  var key = result.parsedInput[appSet.refresh.complexPropertyName].srcLogFile + ":" + eventRecord.format;

  try {
    return outputFormats.jsonTemplates[key];
  } catch (e) {
    return outputFormats.jsonTemplates[key] = findTemplate(result, eventRecord, outputFormats);
  }
}

function findTemplate(result, eventRecord, outputFormats) {
  try {
    return outputFormats.jsonByInputSource[path.basename(result.parsedInput[appSet.refresh.complexPropertyName].srcLogFile)];
  } catch (e) {
    try {
      return outputFormats.jsonByInputFormat[eventRecord.format];
    } catch (f) {
      return { template: { "outputFormatTemplateMissing": true, "parsedInput": result.parsedInput } };
    }
  }
}

function postOperations(obj, outputFormats, input) {
  var ioObj = { "input": input, "initialOutput": appSet.refresh.cloneObject(obj) };

  outputFormats.postOperations.forEach((elem) => performActionOnCondition(elem, ioObj, obj));

  return obj;
}

function performActionOnCondition(elem, ioObj, obj) {
  if (evaluateConditions(elem.conditions, ioObj, obj))
    elem.actions.forEach((action) => setProperty(action, ioObj, obj));
}

function evaluateConditions(conditions, ioObj, output) {
  var obj = { "all": true, "any": false, "input": ioObj.input, "output": output, "initialOutput": ioObj.initialOutput, "result": null };

  Object.entries(conditions).forEach(([k, v]) => {
    for (var i = 0, elem; elem = v[i], obj[k] = (k === "all" ? obj.result ?? true & obj.all : obj.result ?? false | obj.any), i < v.length; i++)
      obj.result = exprEng.evaluateSync(elem, obj[elem.srcObject]);
  });

  return obj.all && (conditions.any.length == 0 || obj.any);
}

function setProperty(elem, ioObj, output) {
  if (typeof(elem.dstProperty) === "string")
    (elem = appSet.refresh.cloneObject(elem)).dstProperty = evaluateNamesSync(splitProperties(elem.dstProperty), exprEng.evaluateByJexlSync);
  if (elem.dstProperty.length === 1)
    output[elem.dstProperty[0]] = exprEng.evaluateSync(elem, ioObj[elem.srcObject] ?? ioObj.initialOutput);
  else
    subProperty(elem, ioObj, output);
}

function subProperty(elem, ioObj, output) {
  var baseProperty = elem.dstProperty.shift();

  if (output[baseProperty] === null || typeof(output[baseProperty]) !== "object")
    output[baseProperty] = {};
  setProperty(elem, ioObj, output[baseProperty]);
}
