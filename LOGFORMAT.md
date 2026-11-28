# How to change logging #

## NGINX ##

### Location of logs ###

The NGINX directives access_log & error_log detail the location logs are to be written, in the case of access_log the format of
logs written is also provided.

**Requirements for log location and format**

* Unless you understand the configuration for the event log interceptor, the log submitter & potentially the reporting of what
  is written to S3 do **not** change an existing log location or the format assigned to that log

### Log formats ###

**Requirements for changing log format definitions**

* When adding new properties to an existing log format do so by adding to the end (right hand side) of the format definition
* Do **not** remove an existing property from a log format
* Always leave a space at the end of the format definitions
    * *the space is needed so that content consistently maps to the correct property names*

## HAProxy ##

### Location of logs ###

**Requirements for log location**

* The location of the haproxy log file is configured in /etc/rsyslog.conf as HAProxy simply logs to syslog
* Unless you understand HAProxy & rsyslog leave HAProxy logging to local2
* Unless you understand rsyslog, logrotate, the configuration for the event log interceptor, log submitter & potentially the
  reporting of what is written to S3 do **not** change an existing log location

### Log format ###

**Requirements for changing log format definitions**

* When adding new properties to the existing log format do so by adding to the end (right hand side) of the format definition
* Do **not** remove an existing property from a log format
* Always leave a space at the end of the format definition NB: you need to escape the space with a backslash
    * *the space is needed so that content consistently maps to the correct property names*