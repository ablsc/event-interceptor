"use strict";

/* This code does what it says but doesn't say what it does - this may sound like a play on words but have a read and see.
 *
 * The actions performed by this code and loaded modules (sourced from under custom/) are determined by the business rules in
 * custom/configuration.json, or whichever business rule configuration file the lambda is pointed at.
 *
 * There are parallels between this lambda and the XSLT transform lambda however there are differences. The XSLT transformer
 * passes on all responsibility of the transformation to a single XSLT so the lambda does not perform much orchestration.
 * The XSLT transformer can do this due to XSLT's versatile capabilities but it comes at a cost, the lambda becomes a conduit
 * for executing an XSLT so all the heavy lifting needs to be performed within the XSLT. The lambda provides little additional
 * benefit, for example there is no use of SAXON's extensibility mechanisms
 * https://www.saxonica.com/documentation12/index.html#!extensibility
 *
 * And yet the rules here don't have the limitations of the Spring Boot apps and the workflow JSON rules, those rules are
 * quite static with limited and restrictive if this then that.
 *
 * In contrast, this lambda has utilized a limited expression language (jexl) and a json templating engine (json-templates)
 * enabling the author of the business rules to transform data via a standardized procedure. While this makes the source code
 * of the lambda more complicated it provides the author of what is more frequently changing a set path for addressing their
 * needs as opposed to a blank 'page' where they can enter anything they can come up with.
 *
 * What we've tried implementing here is a happy middle ground between the flexibility seen with XSLT and the consistency /
 * structure provided by rules seen in the IHE apps and the workflows.
 */

const AWS = require("aws-sdk");
const luxon = require("luxon");

const app = setupApp();
const appSet = app.settings;
const custMods = {};

Object.entries(appSet.resources.js).forEach(([k, v]) => {
  custMods[k] = require(v);
  custMods[k].setApp(app);
  custMods[k].setProperties({ "path": v });
});

AWS.config = new AWS.Config(appSet.awsSdkConfig);

const s3 = new AWS.S3();

custMods.configHandler.init();
custMods.asyncEventHandlers.init(custMods.syncEventProcessor);
custMods.syncEventHandlers.init(luxon, custMods.syncEventProcessor);
custMods.syncEventProcessor.init(luxon, custMods.expressionEngine, custMods.syncEventHandlers);

module.exports.handler = (event, context, callback) => {
  app.currentExecution = { "event": event, "context": context };
  initialize(appSet.refresh = setupApp().settings.refresh);
  if (appSet.refresh.debug)
    trxStartMessage();

  refreshConfig(() => {
    var ap = appSet.refresh.asyncProcessing, eh = new custMods.syncEventHandlers.SyncEventHandler(appSet.config.inputFormats);
    (ap ? app.asyncHandler : app.syncHandler)(eh, event.records, ap ? custMods.asyncEventHandlers.asyncHandleAll : custMods.syncEventHandlers.syncHandleAll, callback);
  });
};

function setupApp(setup) {
  try {
    return require(setup = setup ?? (process.env["APP_SETUP"] ?? "./custom/app.js"));
  } catch (e) {
    console.log("Attempt to load application setup: " + setup + " resulted in error: " + e.message);
    if (app)
      app.log("INPUT", app.currentExecution, app);
    throw "Unable to load application setup";
  }
}

function initialize(cfg) {
  var format = cfg.standardizedDateTimeFormat;

  custMods.expressionEngine.addJexlFunction("localToUTCTimestamp", (arg) => luxon.DateTime.fromFormat(arg, format, {zone: cfg.localTimezone}).setZone(cfg.standardizedTimezone).toFormat(format));
  custMods.expressionEngine.addJexlFunction("padStringifiedJSON", (str, spacing) => custMods.spacer.padStringifiedJSON(str, spacing));
  custMods.expressionEngine.setDebug(cfg.debug);
  custMods.expressionEngine.setCache(cfg.cacheExpressions);
}

function trxStartMessage() {
  app.log("INPUT", app.currentExecution, app);
  if (appSet.refresh.asyncProcessing === appSet.refresh.freezeConfigDuringExecution)
    console.log("Configuration is inconsistent. If config to be loaded just once this suits asynchronous processing, if config to be refreshed during execution this suits synchronous processing");
  if (appSet.refresh.configBucket === undefined || appSet.refresh.configKey === undefined)
    console.log("Configuration bucket and key ought to be set, since not, execution will fallback to embedded configuration");
}

function refreshConfig(configCallback) {
  if (appSet.configState.loadedAt !== null &&
      (appSet.refresh.configReloadFrequency < 0 ||
       Date.now() - appSet.configState.loadedAt < appSet.refresh.configReloadFrequency)) {
    configCallback();
  } else {
    s3.getObject(appSet.refresh.configVersion ?
                 { Bucket: appSet.refresh.configBucket, Key: appSet.refresh.configKey, VersionId: appSet.refresh.configVersion } :
                 { Bucket: appSet.refresh.configBucket, Key: appSet.refresh.configKey }, s3Callback(configCallback));
  }
}

function s3Callback(configCallback) {
  return (err, data) => {
           appSet.configState.loadedAt = Date.now();
           try {
             if (err) throw new Error();
             custMods.expressionEngine.clearCache();
             custMods.syncEventProcessor.clearCache();
             appSet.config = custMods.configHandler.standardize(JSON.parse(data.Body.toString("ascii")), appSet);
             appSet.configState.jsonSource = "S3";
             custMods.configHandler.setSourceId(appSet, data.VersionId);
           } catch (e) {
             custMods.configHandler.fallback(appSet);
           }
           configCallback();
         };
}
