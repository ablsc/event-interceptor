"use strict";

const path = require("path");
const crypto = require("crypto");
const cloneDeep = require("clone-deep");
const canonicalize = require("canonicalize");

const ajv = {
  "module": null,
  "instance": null,
  "validate": null
};

var app,
    appSet,
    properties;

module.exports.setApp = (v) => { app = v; };
module.exports.setProperties = (v) => { properties = v; };

module.exports.init = () => {
  appSet = app.settings;

  ajv.module = require(appSet.ajv.module);

  var opts = cloneDeep(appSet.ajv.options),
      rootSchema = require(resolvePath(appSet.resources.json.rootSchema));

  opts.schemas = [
    rootSchema,
    require(resolvePath(appSet.resources.json.defsSchema))
  ];

  ajv.instance = new ajv.module(opts);
  ajv.validate = ajv.instance.getSchema(rootSchema.$id);
};

module.exports.standardize = (config) => {
  validateJSON(config);

  var result = verifyMD5MatchesConfig(config);

  if (!result.verified) {
    appSet.configState.unexpectedState = `MD5 of configuration at runtime (${result.runtimeMD5}) does not match MD5 generated at buildtime (${config.configMD5})`;
    console.log(appSet.configState.unexpectedState);
  }

  Object.entries(config.inputFormats.byEventSource).forEach(([k, v]) => {
    Object.entries(v).forEach(([k, v]) => {
      Object.entries(v).forEach(([k, v]) => {
        v.confirmMatch = v.confirmMatch ?? "true";
        v.eventRecordName = v.eventRecordName ?? "eventRecord";
      });
    });
  });

  Object.entries(config.inputFormats.byRecordFormat).forEach(([k, v]) => {
    v.eventRecordName = v.eventRecordName ?? "eventRecord";
  });

  config.inputFallback.default.transforms.forEach((elem) => {
    standardizeCondition(elem);
    if (appSet.refresh.combineExpressions)
      combineConditionAction(elem);
    setObjectsDefault(elem.actions, "srcObject", "output");
  });

  config.inputFallback.eventSource = config.inputFallback.eventSource ?? {};

  Object.entries(config.inputFallback.eventSource).forEach(([k, v]) => {
    v.transforms.forEach((elem) => {
      standardizeCondition(elem);
      if (appSet.refresh.combineExpressions)
        combineConditionAction(elem);
      setObjectsDefault(elem.actions, "srcObject", "output");
    });
  });

  Object.entries(config.outputFormats).forEach(([k, v]) => {
    v.jsonByInputFormat = v.jsonByInputFormat ?? {};
    v.jsonByInputSource = v.jsonByInputSource ?? {};
    v.jsonTemplates = {};
    Object.entries(v.jsonByInputFormat).forEach(([k2, v2]) => {
      v.jsonByInputFormat[k2] = { template: v2, stringifiedTemplate: canonicalize(v2) }; // use hash.js to generate the hash of the stringified template... avoids the key that's created using the stringified template being so long
    });
    Object.entries(v.jsonByInputSource).forEach(([k2, v2]) => {
      v.jsonByInputSource[k2] = { template: v2, stringifiedTemplate: canonicalize(v2) };
    });
    (v.postOperations = v.postOperations ?? []).forEach((elem) => {
      standardizeCondition(elem);
      if (appSet.refresh.combineExpressions)
        combineConditionAction(elem);
      setObjectsDefault(elem.actions, "srcObject", "output");
    });
  });

  config.eventToStreamMapping = config.eventToStreamMapping ?? {};

  config.outputFilters = config.outputFilters ?? {};
  Object.entries(config.outputFilters).forEach(([k, v]) => {
    if (Array.isArray(v))
      config.outputFilters[k] = config.outputFilters[k].join(" || ");
  });

  return config;
};

function resolvePath(src) {
  return "./" + path.join(path.relative(path.dirname(properties.path), path.dirname(src)), path.basename(src));
}

function validateJSON(config) {
  if (!ajv.validate(config)) {
    console.log(`Details of JSON sourced externally - repoCommitId: ${config.repoCommitId}, configMD5: ${config.configMD5}`);
    console.log("Validation errors with JSON: " + ajv.instance.errorsText(ajv.validate.errors));
    console.log("Causing fallback to configuration embedded within lambda");
    throw new Error();
  }
}

function verifyMD5MatchesConfig(config) {
  var clonedCfg = cloneDeep(config),
      rtConfigMD5;

  delete clonedCfg.configMD5;
  delete clonedCfg.repoCommitId;

  rtConfigMD5 = crypto.createHash("md5").update(canonicalize(clonedCfg)).digest("hex");

  return { "verified": rtConfigMD5 === config.configMD5, "runtimeMD5": rtConfigMD5 };
}

function standardizeCondition(elem) {
  elem.conditions = elem.conditions ?? {};
  setObjectsDefault(elem.conditions.all = elem.conditions.all ?? [], "srcObject", "output");
  setObjectsDefault(elem.conditions.any = elem.conditions.any ?? [], "srcObject", "output");
}

function setObjectsDefault(elem, property, value) {
  elem.forEach((elem) => {
    elem[property] = elem[property] ?? value;
  });
}

function combineConditionAction(obj) {
  obj.forEach((elem) => {
    if ((elem.conditions.all.length |
         elem.conditions.any.length) &&
        elem.actions.length === 1 &&
        allJexl(elem.conditions, elem.actions)) {
      elem.expression = constructCondition(elem.conditions) + " ? " + elem.actions[0].expression + " : " + elem.actions[0].dstProperty;
      elem.conditions = { all: [], any: [] };
    }
  });
}

function allJexl(conditions, actions) {
  var justJexl = true;

  Object.entries(conditions).forEach(([k, v]) => {
    v.forEach((elem) => {
      justJexl &= (elem.type === "jexl");
    });
  });

  actions.forEach((elem) => {
    justJexl &= (elem.type === "jexl");
  });

  return justJexl;
}

function constructCondition(conditions) {
  var ands = combineConditions(conditions.all, " && "),
      ors = combineConditions(conditions.any, " || ");

  return ands + (ands.length | ors.length ? " && " : "") + ors;
}

function combineConditions(conditions, combiner) {
  var arr = [];

  conditions.forEach((elem) => {
    arr.push(elem.expression);
  });

  return arr.length > 0 ? "(" + arr.join(combiner) + ")" : "";
}

// this modules interface could be cleaned up by using a class that encapsulates the idea behind fallback and setSourceId and standardize would no longer need to be exposed
// app would be a member variable of this new class and the code in index.js's s3Callback would be reduced, no setting jsonSource in s3Callback for example

module.exports.fallback = () => {
  if (appSet.refresh.configFallback && appSet.config === null) {
    appSet.config = module.exports.standardize(require(resolvePath(appSet.resources.json.configuration)), appSet);
    appSet.configState.jsonSource = "embedded";
    module.exports.setSourceId(appSet);
  }
};

module.exports.setSourceId = (versionId) => {
  appSet.configState.versionId = appSet.configState.repoCommitId = null;
  appSet.configState.configMD5 = appSet.config.configMD5;
  if (versionId)
    appSet.configState.versionId = versionId;
  else
    appSet.configState.repoCommitId = appSet.config.repoCommitId;
};
