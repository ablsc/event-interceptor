"use strict";

const structChrs = {
  "\"": {
    "character": "\"",
    "matches": "\"",
    "escapeChr": "\\",
    "type": "string"
  }
};

var app,
    properties;

module.exports.setApp = (v) => { app = v; };
module.exports.setProperties = (v) => { properties = v; };

module.exports.padStringifiedJSON = (str, spacing) => {
  var result = "",
      chrs = [];

  spacing = typeof(spacing) === "string" ? JSON.parse(spacing) : spacing;

  Object.keys(spacing).forEach((k) => {
    if (!chrs.includes(k.slice(-1))) chrs.push(k.slice(-1));
  });

  for (var i = 0, chr; chr = str.charAt(i), i < str.length; i++)
    if (chrs.includes(chr)) {
      result += " ".repeat(spacing["before-" + chr] ?? 0) + chr + " ".repeat(spacing["after-" + chr] ?? 0);
    } else if (chr === "\"") {
      result += str.substring(i, i = i + gobblePair(str.substring(i), "\""));
      i--;
    } else {
      result += chr;
    }

  return result;
};

function gobblePair(str, opening) {
  var stack = [ structChrs[opening] ];

  for (var i = 1, chr; chr = str.charAt(i), i < str.length && stack.length > 0; i++)
    if (chr in structChrs)
      stackChange(stack, structChrs[chr], str.charAt(i - 1));

  return i;
}

function stackChange(stack, structChr, prevChr) {
  var top = stack.slice(-1)[0];

  if (structChr.matches === top.character && structChr.escapeChr !== prevChr)
    stack.pop();
}
