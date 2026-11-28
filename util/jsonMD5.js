"use strict";

const fs = require("fs");
const canonicalize = require("canonicalize");
const crypto = require("crypto");

console.log(crypto.createHash("md5").update(canonicalize(JSON.parse(fs.readFileSync(0, "utf-8")))).digest("hex"));