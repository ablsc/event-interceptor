"use strict";

const path = require("path");
//const lexer = require("jexl/dist/Lexer.js");
//const grammar = require("jexl/dist/grammar.js");

function resolvePath(src) {
  return "./" + path.join(path.relative(path.dirname(scriptPath), path.dirname(src)), path.basename(src));
}

/*
function eventRecordPropertiesDefined(expression, format, eventRecordName, directive, eventSource, formatDefName) {
  var formatProperties = determineProperties(format, directive),
      l = new lexer(grammar.getGrammar()),
      tokens = l.tokenize(expression),
      property = [];

  for (var i = 0; i < tokens.length; i++)
    if (tokens[i].type === "identifier" && tokens[i].value === eventRecordName && (i === 0 || tokens[i - 1].type !== "dot")) {
      property.push(tokens[i].value);
    } else if ((tokens[i].type === "identifier" || tokens[i].type === "literal") && tokens[i].value === "properties" && property.length > 0) {
      property.push(tokens[i].value);
    } else if ((tokens[i].type === "identifier" || tokens[i].type === "literal") && property.length > 0) {
      property.push(tokens[i].value);
    } else if ((tokens[i].type === "dot" || tokens[i].type === "openBracket" || tokens[i].type === "closeBracket") && property.length > 0) {
      continue;
    } else {
      if (property.length === 3 && property[0] === eventRecordName)
        if (!formatProperties.includes(property[2]))
          throw new Error(`Property ${property[2]} not defined in format statement ${format} defined in inputFormats.byEventSource.${eventSource}.recordFormats.${formatDefName}`);
      property = [];
    }
}

function determineProperties(format, directive) {
  var formatProperties = [],
      match;

  while ((match = directive.exec(format)))
    formatProperties.push(match[1]);

  return formatProperties;
}
*/

// path to this script from the base of the repository
const scriptPath = "./util/validateConsistency.js";

const app = require(resolvePath("./custom/app.js"));
const appSet = app.settings;

const config = require(resolvePath(appSet.resources.json.configuration));

const templatePropertyRegex = new RegExp('{{([^{}]+)}}[^{]*', 'gm');

Object.entries(config.inputFormats.byEventSource).forEach(([k, v]) => {
  if (!config.outputFormats.hasOwnProperty(k))
    throw new Error(`${k} property does not exist under outputFormats`);
  var eventSource = k;
  Object.entries(v.fileFormatMapping).forEach(([k, v]) => {
    v.forEach((elem) => {
      if (!config.inputFormats.byEventSource[eventSource].recordFormats.hasOwnProperty(elem))
        throw new Error(`${elem} property does not exist under inputFormats.byEventSource.${eventSource}.recordFormats`);
    });
  });
  Object.entries(v.recordFormats).forEach(([k, v]) => {
    if (eventSource === "nginx" && v.type !== "nginx format definition" && v.type !== "regular expression")
      throw new Error(`inputFormats.byEventSource.${eventSource}.recordFormats.${k}.type set to an unrecognized value of ${v.type}`);
    if (eventSource === "haproxy" && v.type !== "regular expression")
      throw new Error(`inputFormats.byEventSource.${eventSource}.recordFormats.${k}.type set to an unrecognized value of ${v.type}`);
  });
});

Object.entries(config.outputFormats).forEach(([k, v]) => {
  var eventSource = k;
  Object.entries(v.jsonByInputFormat ?? {}).forEach(([k, v]) => {
    if (!config.inputFormats.byEventSource.hasOwnProperty(eventSource))
      throw new Error(`${eventSource} property does not exist under inputFormats.byEventSource`);
    if (!config.inputFormats.byEventSource[eventSource].recordFormats.hasOwnProperty(k))
      throw new Error(`${k} property does not exist under inputFormats.byEventSource.${eventSource}.recordFormats`);
  });
  Object.entries(v.jsonByInputSource ?? {}).forEach(([k, v]) => {
    var file = k,
        found = false;
    Object.entries(config.inputFormats.byEventSource[eventSource].fileFormatMapping).forEach(([k, v]) => {
      found |= (file === path.basename(k));
    });
    if (!found)
      throw new Error(`${file} not found in inputFormats.byEventSource.${eventSource}.fileFormatMapping`);
  });
});

Object.entries(config.outputFormats).forEach(([k, v]) => {
  var eventSource = k;
  Object.entries(v.jsonByInputFormat ?? {}).forEach(([k, v]) => {
    var format = k;
    Object.entries(v).forEach(([k, v]) => {
      if (v !== null && v.match(templatePropertyRegex)) {
        var properties = v.replace(templatePropertyRegex, "$1 ").trim().split(" "),
            found = false;
        properties.forEach((elem) => {
          found |= config.inputFormats.byEventSource[eventSource].recordFormats[format].recordToOutputMapping.hasOwnProperty(elem);
        });
        if (!found)
          throw new Error(`${properties} not all found in inputFormats.byEventSource.${eventSource}.recordFormats.${format}.recordToOutputMapping`);
      }
    });
  });
  Object.entries(v.jsonByInputSource ?? {}).forEach(([k, v]) => {
    var file = k;
    Object.entries(v).forEach(([k, v]) => {
      if (v !== null && v.match(templatePropertyRegex)) {
        var properties = v.replace(templatePropertyRegex, "$1 ").trim().split(" ");
        properties.forEach((elem) => {
          Object.entries(config.inputFormats.byEventSource[eventSource].fileFormatMapping).forEach(([k, v]) => {
            if (file === path.basename(k))
              v.forEach((elem2) => {
                if (!config.inputFormats.byEventSource[eventSource].recordFormats[elem2].recordToOutputMapping.hasOwnProperty(elem))
                  throw new Error(`${elem} not found in inputFormats.byEventSource.${eventSource}.recordFormats.${elem2}.recordToOutputMapping`);
              });
          });
        });
      }
    });
  });
});

/* This approach is flawed, only option I can see is to have canned contexts, evaluate the expression and report it if it bombs out
Object.entries(config.inputFormats.byEventSource).forEach(([k, v]) => {
  var eventSource = k;
  Object.entries(v.recordFormats).forEach(([k, v]) => {
    var eventRecordName = v.eventRecordName ?? "eventRecord",
        formatDefName = k,
        formatDef = v;
    if (v.confirmMatch)
      if (v.type === "nginx format definition") {
        eventRecordPropertiesDefined(v.confirmMatch, v.format, eventRecordName, /\$([a-z_]+)(.)?([^\$]+)?/g, eventSource, k);
      } else if (formatDef.type === "regular expression") {
        eventRecordPropertiesDefined(v.confirmMatch, v.format, eventRecordName, /\(\?\<([^>]*)\>/g, eventSource, k);
      }
    Object.entries(v.recordToOutputMapping).forEach(([k, v]) => {
      if (formatDef.type === "nginx format definition") {
        eventRecordPropertiesDefined(v, formatDef.format, eventRecordName, /\$([a-z_]+)(.)?([^\$]+)?/g, eventSource, formatDefName);
      } else if (formatDef.type === "regular expression") {
        eventRecordPropertiesDefined(v, formatDef.format, eventRecordName, /\(\?\<([^>]*)\>/g, eventSource, formatDefName);
      }
    });
  });
});
*/

/*

Currently not considering the situation where the expression checks whether property is undefined

where eventSource is nginx or haproxy the following additional properties are valid

eventRecord
eventRecord.properties

eventSource
messageInfo.srcSrvName
messageInfo.srcSrvIP
messageInfo.srcLogFile
messageInfo.submissionAttempt
messageInfo.submittedAt
messageInfo.collectedAt
messageInfo.trxCtr

may take a different approach to validating the properties which should simplify the code

consider building a list of all valid properties and then extract all properties from an expression and confirm they're in the valid list


Other properties to consider valid

messageInfo.unencodedLine
messageInfo

protocol
eventSource
timestamp
rhTrxId
customerId
event
messageInfo.remoteIP
messageInfo.result
messageInfo.size
messafeInfo.file
messageInfo.mode
messageInfo.ownerAndGroup
messageInfo.modifiedTime
messageInfo.newFile
messageInfo.oldFile
messageInfo.message
messageInfo.group
messageInfo.username
messageInfo.collectedAt
messageInfo.submissionAttempt
messageInfo.submittedAt
messageInfo.trxCtr
messageInfo.base64EncodedLine
messageType

 */
