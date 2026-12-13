"use strict";

/* This code does what it says but doesn't say what it does.
 *
 * The actions performed by this code and loaded modules (sourced from under custom/) are determined by the business rules in
 * custom/configuration.json, or whichever business rule configuration file the lambda is pointed at.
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

  refreshConfig(handleEvent(event, callback));
};

function handleEvent(event, callback) {
  return () => {
    var ap = appSet.refresh.asyncProcessing;

    custMods.syncEventProcessor.setEventHandler(new custMods.syncEventHandlers.SyncEventHandler(appSet.config.inputFormats));

    (ap ? app.asyncHandler : app.syncHandler)(event.records, ap ? custMods.asyncEventHandlers.asyncHandleAll : custMods.syncEventHandlers.syncHandleAll, callback);
  };
}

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
