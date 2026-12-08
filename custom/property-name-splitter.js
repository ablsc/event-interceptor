"use strict";

const propChrs = {
  ".": false,
  "[": true,
  "]": false
};

const structChrs = {
  "\"": {
    "character": "\"",
    "matches": "\"",
    "escapeChr": "\\",
    "type": "string"
  },
  "'": {
    "character": "'",
    "matches": "'",
    "escapeChr": "\\",
    "type": "string"
  },
  "(": {
    "character": "(",
    "matches": ")",
    "action": "open"
  },
  ")": {
    "character": ")",
    "matches": "(",
    "action": "close"
  },
  "[": {
    "character": "[",
    "matches": "]",
    "action": "open"
  },
  "]": {
    "character": "]",
    "matches": "[",
    "action": "close"
  },
  "{": {
    "character": "{",
    "matches": "}",
    "action": "open"
  },
  "}": {
    "character": "}",
    "matches": "{",
    "action": "close"
  }
};

var app,
    properties;

module.exports.setApp = (v) => { app = v; };
module.exports.setProperties = (v) => { properties = v; };

module.exports.splitProperties = (str) => {
  var properties = [],
      property = [];

  for (var i = 0, chr; chr = str.charAt(i), i < str.length; i++)
    if (chr in propChrs)
      appendProperties(properties, property, propChrs[chr] ? str.substring(i + 1, i = i + gobblePair(str.substring(i), "[") - 1) : null);
    else
      property.push(chr);
  
  return appendProperties(properties, property);
};

module.exports.evaluateNamesSync = (properties, evalCallback) => {
  properties.forEach((elem, i, array) => {
    array[i] = elem.type === "expression" ? evalCallback(elem.value) : elem.value;
  });
  
  return properties;
};

function appendProperties(properties, property, nextProperty) {
  if (property.length)
    properties.push({ "type": "property name", "value": property.splice(0).join("") });
  if (nextProperty)
    properties.push({ "type": "expression", "value": nextProperty });

  return properties;
}

function gobblePair(str, opening) {
  var stack = [ structChrs[opening] ];

  for (var i = 1, chr; chr = str.charAt(i), i < str.length && stack.length > 0; i++)
    if (chr in structChrs)
      stackChange(stack, structChrs[chr], str.charAt(i - 1));

  return i;
}

function stackChange(stack, structChr, prevChr) {
  var top = stack.slice(-1)[0];

  if (top.type !== "string" && (structChr.action === "open" || structChr.type === "string" && structChr.escapeChr !== prevChr))
    stack.push(structChr);
  else if (top.type !== "string" && structChr.action === "close" || top.type === "string" && structChr.matches === top.character && structChr.escapeChr !== prevChr)
    stack.pop();
}
