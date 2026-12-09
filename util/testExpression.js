"use strict";

const jexl = require("jexl");
const path = require("path");
const luxon = require("luxon");
const parse = require("json-templates");

function resolvePath(src) {
  return "./" + path.join(path.relative(path.dirname(scriptPath), path.dirname(src)), path.basename(src));
}

// path to this script from the base of the repository
const scriptPath = "./util/testExpression.js";

const app = require(resolvePath("./custom/app.js")),
      appSet = app.settings;

const config = require(resolvePath(appSet.resources.json.configuration)),
      tests = require(resolvePath("./util/testExpression.json"));

const testedExpressions = [];

const custMods = {
  expressionEngine: require(resolvePath(appSet.resources.js.expressionEngine)),
  spacer: require(resolvePath(appSet.resources.js.spacer))
};

custMods.expressionEngine.setApp(app);
custMods.expressionEngine.setProperties({ "path": appSet.resources.js.expressionEngine });
custMods.spacer.setApp(app);
custMods.spacer.setProperties({ "path": appSet.resources.js.spacer });

var format = app.settings.refresh.standardizedDateTimeFormat,
    localTimezone = app.settings.refresh.localTimezone,
    standardizedTimezone = app.settings.refresh.standardizedTimezone;
custMods.expressionEngine.addJexlFunction("localToUTCTimestamp", (arg) => luxon.DateTime.fromFormat(arg, format, {zone: localTimezone}).setZone(standardizedTimezone).toFormat(format));
custMods.expressionEngine.addJexlFunction("padStringifiedJSON", (str, spacing) => custMods.spacer.padStringifiedJSON(str, spacing));

Object.entries(tests.testGroups).forEach(([k, v1]) => {
  if (!v1.hasOwnProperty("status") || "DISABLED" !== v1.status.toUpperCase()) {
    if (!v1.hasOwnProperty("evalExpressionFormat")) v1.evalExpressionFormat = "{{expression}}";
    const expression = jexl.evalSync(v1.jsonProperty, config);
    if (v1.tests.length > 0) {
      if (!testedExpressions.includes(expression))
        testedExpressions.push(expression);
      else
        console.log(`DUPLICATE EXPRESSION: ${v1.jsonProperty} - ${expression}`);
    }
    Object.entries(v1.tests).forEach(([k, v2]) => {
      var result = custMods.expressionEngine.evaluateByJexlSync(parse(v1.evalExpressionFormat)({ "expression": expression }), v2.input);
      if (result === v2.expectedResult) {
        console.log(`${v2.ID} TEST PASSED`);
      } else {
        throw new Error(`${v2.ID} TEST FAILED: ${expression} with ${JSON.stringify(v2.input)} did not evaluate to ${JSON.stringify(v2.expectedResult)} but instead returned ${JSON.stringify(result)}`);
      }
    });
  }
});

// collect expressions

const expressionsFound = [];

function compileConditionsAndActions(elem) {
  if (elem.conditions) {
    (elem.conditions.all ?? []).forEach((elem) => {
      if (elem.type === "jexl")
        expressionsFound.push(elem.expression);
    });
    (elem.conditions.any ?? []).forEach((elem) => {
      if (elem.type === "jexl")
        expressionsFound.push(elem.expression);
    });
  }
  elem.actions.forEach((elem) => {
    if (elem.type === "jexl")
      expressionsFound.push(elem.expression);
  });
}

Object.entries(config.eventToStreamMapping).forEach(([k, v]) => {
  if (v.type === "jexl")
    expressionsFound.push(v.expression);
});

Object.entries(config.inputFormats.byEventSource).forEach(([k, v]) => {
  Object.entries(v).forEach(([k, v]) => {
    Object.entries(v).forEach(([k, v]) => {
      if (v.confirmMatch)
        expressionsFound.push(v.confirmMatch);
      if (v.recordToOutputMapping)
        Object.entries(v.recordToOutputMapping).forEach(([k, v]) => {
          expressionsFound.push(v);
        });
    });
  });
});

Object.entries(config.inputFallback).forEach(([k, v]) => {
  if (k === "default")
    v.transforms.forEach((elem) => {
      compileConditionsAndActions(elem);
    });
  if (k === "eventSource")
    Object.entries(v).forEach(([k, v]) => {
      v.transforms.forEach((elem) => {
        compileConditionsAndActions(elem);
      });
    });
});

Object.entries(config.outputFormats).forEach(([k, v]) => {
  v.postOperations.forEach((elem) => {
    compileConditionsAndActions(elem);
  });
});

Object.entries(expressionsFound).forEach(([k, v]) => {
  if (!testedExpressions.includes(v))
    throw new Error(`expression ${v} found in ${appSet.resources.json.configuration} is not covered by any test cases`);
});
