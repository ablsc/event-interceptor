"use strict";

const jexl = require("jexl");

var functions = {
      "Date": (...args) => new (Date.bind.apply(Date, [null, ...args]))(),
      "toISOString": (d) => d.toISOString(),
      "dateParse": (d) => Date.parse(d),
      "slice": (arg, ...args) => (Array.isArray(arg) ? [] : "").slice.apply(arg, args),
      "split": (str, ...args) => "".split.apply(str, args),
      "replace": (str1, str2, str3) => str1.replace(str2, str3),
      "substr": (str, ...args) => "".substr.apply(str, args),
      "indexOf": (arg, ...args) => (Array.isArray(arg) ? [] : "").indexOf.apply(arg, args),
      "lastIndexOf": (arg, ...args) => (Array.isArray(arg) ? [] : "").lastIndexOf.apply(arg, args),
      "toUpperCase": (str) => str.toUpperCase(),
      "match": (str, regex) => str.match(regex),
      "parseInt": (arg) => Number.parseInt(arg),
      "isNaN": (arg) => isNaN(arg), // instead of Number.isNaN
      "stringify": (obj) => JSON.stringify(obj),
      "join": (arr, arg) => arr.join(arg),
      "typeof": (arg) => typeof(arg),
      "len": (arg) => arg.length,
      "RegExp": (...args) => new (RegExp.bind.apply(RegExp, [null, ...args]))(),
      "isArray": (arg) => Array.isArray(arg),
      "base64Decode": (arg) => Buffer.from(arg, "base64").toString(),
      "deleteProperty": (parent, child) => { delete parent[child]; return parent; },
      "defaultString": (str, defaultStr) => { return str ?? defaultStr ?? ""; },
      "startsWith": (str1, str2) => str1.startsWith(str2),
      "endsWith": (str1, str2) => str1.endsWith(str2),
      "trim": (str) => str.trim(),
      "ltrim": (str) => str.trimLeft(),
      "rtrim": (str) => str.trimRight(),
      "isObject": (arg) => typeof(arg) === "object" && !Array.isArray(arg) && arg !== null,
      "parsedInputToObject": (obj) => {
        var other = {};

console.log(`parsedInputToObject: ${app.settings}`);

        Object.entries(obj).forEach(([k, v]) => {
          if (k !== app.settings.refresh.eventSourcePropertyName && k !== app.settings.refresh.complexPropertyName)
            other[k] = v;
          });

          return {
            ...obj[app.settings.refresh.complexPropertyName],
            ...other
          };
        },
        "toJSString": (arg) => (arg ?? (typeof(arg) === "undefined" ? "undefined" : "null")).toString() // naming a function exposed to jexl as toString causes an exception when it's called so just don't name a function toString
                                                                                                        // it may be because of what's discussed in https://github.com/TomFrost/Jexl/issues/92
      },
    debug = false,
    cache = false,
    expressionCache = {},
    evaluationFunctionsSync = {
      "jexl": (expression, context) => evaluateJexlExpressionSync(expression, context)
    },
    app,
    properties;

jexl.addFunctions(functions);

// replace setDebug and setCache with setOptions

module.exports.setApp = (v) => { app = v; };
module.exports.setProperties = (v) => { properties = v; };

module.exports.setDebug = (val) => { debug = val; };
module.exports.setCache = (val) => { cache = val; };
module.exports.evaluateSync = (typedExpression, context) => evaluateTypedExpressionSync(typedExpression, context);
module.exports.evaluateByJexlSync = (expression, context) => evaluateJexlExpressionSync(expression, context);
module.exports.clearCache = () => { expressionCache = {}; };
module.exports.addJexlFunction = (name, funct) => { functions.name = funct; jexl.addFunction(name, funct) };
module.exports.functionNameList = () => Object.keys(functions);

function evaluateTypedExpressionSync(typedExpression, context) {
  try {
    return evaluationFunctionsSync[typedExpression.type](typedExpression.expression, context);
  } catch (e) {
    throw `error: ${e.message}, typedExpr: ${JSON.stringify(typedExpression)}, context: ${JSON.stringify(context)}`;
  }
}

// the debug makes sense to log out every jexl evaluation but I think we should move the try catch from evaluateTypedExpression to evaluateJexlExpression
// if evaluationFunctions[typedExpression.type] returns undefined and thus an exception is thrown sobeit.

function evaluateJexlExpressionSync(expression, context) {
  if (debug)
    console.log({ "type": "jexl", "expression": expression, "context": JSON.stringify(context) });

  return cache ? compileJexlExpression(expression).evalSync(context) : jexl.evalSync(expression, context);
}

function compileJexlExpression(expression) {
  var property = `jexl:${expression}`;

  if (!expressionCache.hasOwnProperty(property))
    expressionCache[property] = jexl.compile(expression);

  return expressionCache[property];
}
