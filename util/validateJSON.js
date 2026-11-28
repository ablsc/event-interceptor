"use strict";

const path = require("path");
const cloneDeep = require("clone-deep");

function resolvePath(src) {
  return "./" + path.join(path.relative(path.dirname(scriptPath), path.dirname(src)), path.basename(src));
}

// path to this script from the base of the repository
const scriptPath = "./util/validateJSON.js";

const app = require(resolvePath("./custom/app.js"));
const appSet = app.settings;

const ajv = {
  "module": null,
  "instance": null,
  "validate": null
};

ajv.module = require(appSet.ajv.module);

var opts = cloneDeep(appSet.ajv.options),
    rootSchema = require(resolvePath(appSet.resources.json.rootSchema));

opts.schemas = [
  rootSchema,
  require(resolvePath(appSet.resources.json.defsSchema))
];

ajv.instance = new ajv.module(opts);
ajv.validate = ajv.instance.getSchema(rootSchema.$id);

if (!ajv.validate(require(resolvePath(appSet.resources.json.configuration)))) {
  throw new Error(ajv.instance.errorsText(ajv.validate.errors));
}