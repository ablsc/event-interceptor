"use strict";

/* This lambda exists so you can use it along with the field tester to migrate kinesis streams from no transformer to the event log interceptor
 */
module.exports.handler = (event, context, callback) => {
  callback(null, event);
};