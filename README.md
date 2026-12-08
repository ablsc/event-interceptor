# Purpose #

The event interceptor is an [Amazon Data Firehose transformer](https://docs.aws.amazon.com/firehose/latest/dev/data-transformation.html)

It is designed Intercept every event that is destined for Universal Logging, once intercepted we can perform actions such as

* transform a record
* stop record from reaching storage that Amazon Data Firehose is configured to store its output to
* based on one or more source records produce multiple records (can not think of a reason to do this but it looks possible)
* could support dynamically loaded code that can examine each record perform some function that isn't easily achieved via
  this lambda's configuration

# Out of scope #

The following would be better to implement off of where the delivery stream sends the data

* examine record and decide whether performing an action is necessary ie. raise a PagerDuty alertt
* initiate a sequence of actions based on a record or set of records

# Aspiration #

If we can come close to this we'll be doing well.

![Aspiration](images/1969-Jensen-Interceptor.jpeg)

This lambda is worlds behind BPF (Berkley Packet Filter) but the following sections of a video on the Linux Kernel from
[protocol implementations](https://www.youtube.com/watch?v=yt29BKVfI0I&t=1425s) and
[BPF instead of iptables](https://www.youtube.com/watch?v=yt29BKVfI0I&t=1508s) hits the point that has tried to be implemented with
this lambda.

# Overview #

The following provides a basic view of what this lambda does

![Overview](images/event-log-interceptor-overview.png)

The following relates the Data and Delivery Streams to this particular use case

![Data and Delivery Stream overview](images/data-and-delivery-stream-overview.png)

The following provides a view of how the business rules are structure and used

![Transformation business rules](images/interceptor-transformation-business-rules.png)

# Alternative #

See [alternatives](./ALTERNATIVE.md) for different approaches to solving this problem.

# Usage #

## How to call/invoke ##

This lambda is intended to be invoked by Amazon Data Firehose. If you want to invoke without Firehose then you can review this lambda's
source code and the AWS documentation on Firehose invoking a transformation lambda or review this project's [test lambda](util/testLambda.js).

There are five javascript files at the base on this repository, index.js is the lambda that's documented here. fieldTester.js and
fieldTestAgent.js are a second set of lambdas (thrown in here as they were written to address the issue where a transformer is implemented
in just one place without any way to phase in a replacement, ultimately these should probably be moved out to their own separate project),
for details on fieldTester.js and fieldTestAgent.js see [How to migrate from one firehose transformer to another](./MIGRATOR.md).
noopTransform.js as its name suggestions, does not perform any transformations and obsoleteFieldTester.js is destined for the scrap heap.

## How to configure ##

The intention with the configuration for this lambda is to place as much control as possible in the configuration. For example
when additional record formats need to be handled there should be no need to change the lambda's source code, it is all a matter
of configuration.

Refer to [How to change logging](./LOGFORMAT.md) if you need to change an existing record format or add a new source file.

### Safety measures ###

As this lambda is so highly driven by its configuration, some effort has been taken to protect against invalid configuration. The
environment variables below enable a lot of control and their defaults are intended to be a 'safe' choice.

JSON schema validation is also in place at build and run time where if the run time validation fails the configuration embedded
within the lambda is used instead since that must have passed validation at build time. As the JSON configuration includes strings
that are expressions needing to be evaluated and not something possible to validate via JSON schema, during build time we ensure
all expressions successfully compile and can be evaluated using the expression engine.

On a different topic, specifically the safety of the expression language itself. Firstly jexl does not utilise javascript's eval
function however as is reported here [jexl issue #92](https://github.com/TomFrost/Jexl/issues/92), javascript's prototyping can
be used to call functions/methods just as if they had been made available via jexl's addFunction. To address this issue the plan
is to use jexl's lexer to ensure there are no expressions accessing properties or functions of primitive types or of functions
exposed to the runtime. For objects exposed via the context there should not be any calls to those object's functions. The
reasoning being no expressions for this project should be so complex. That complexity when necessary would be hidden within a
function exposed to jexl's runtime.

Since the results of the lexer don't indicate what's an object exposed through the context vs what's a function exposed to jexl's
runtime we need to determine what's a function based on the name. To address this a function functionNameList has been exposed by
the expression engine module so this is possible.

By enforcing these limitations on the expressions, I see no way to leverage jexl and access something you shouldn't be able to.
Not that it's proposed to expose expression authoring to end users, which is when these safety measures are a must have,
but it's good to know expressions are appropriately restricted. It will also enforce good expression authoring :-)

I'm also looking into supporting other expression engines such as bonsai-js and marcbachmann's cel-js.

### Environment variables ###

#### Required defaults ####

* **TZ**: needs to be UTC (UTC is the default for AWS Lambdas)

#### Primary variables ####

* **CONFIG_BUCKET**: S3 bucket containing configuration for this lambda
* **CONFIG_KEY**: S3 key of configuration for this lambda
* **CONFIG_VERSION**: S3 object version of configuration for this lambda (optional but recommended for production)

#### Secondary variables ####

* **APP_SETUP**: Location of application setup javascript module (optional, default ./custom/app.js)
* **EVENT_SOURCE_PROPERTY_NAME**: Name of property that details source of event (optional, default eventSource)
* **COMPLEX_PROPERTY_NAME**: Name of property where value is is an object/array, not string, number or boolean (optional, default messageInfo)
* **ASYNC_PROCESSING**: Whether to process asynchronously (optional, default false)
* **CONFIG_RELOAD_FREQUENCY**: Frequency (ms) to reload configuration (optional, default 300s)
* **RECORDS_TO_QUEUE**: Number of records to queue when processing asynchronously (optional, default 1)
* **CACHE_EXPRESSIONS**: Whether expressions are to be cached (optional, default false)
* **CACHE_TEMPLATES**: Whether templates are to be cached (optional, default false)
* **LOCAL_TIMEZONE**: Local timezone (optional, default America/New_York)
* **LOCAL_DATETIME_FORMAT**: Local datetime format (optional, default yyyy-MM-dd'T'HH:mm:ssZZ)
* **STANDARDIZED_TIMEZONE**: Standardized timezone (optional, default UTC)
* **STANDARDIZED_DATETIME_FORMAT**: Standardized datetime format (optional, default yyyy-MM-dd HH:mm:ss)
* **PARSE_EMPTY_LINES**: Whether empty lines are to be processed (optional, default false)
* **HTTP_CONNECT_TIMEOUT**: AWS SDK connect timeout (ms) (optional, default 1s)
* **HTTP_TIMEOUT**: AWS SDK timeout (ms) (optional, default 3s)
* **LOG_CHUNK_SIZE**: Chunk size for logs (optional, default 1024)
* **BASE64_ENCODE_LOGS**: Whether logs are to be base64 encoded (optional, default false)
* **DEBUG**: Whether to log out debug messages (optional, default false)
* **FULL_CLONE**: Whether to perform deep (full) or shallow object cloning (optional, default false)
* **COMBINE_EXPRESSIONS**: Whether to attempt combining expressions to reduce number of evaluations (optional, default false)
* **GZIP_HEADER**: The first sequence of bytes singaling the following is a gzip stream (optional, default 31,139,8,0,0,0,0,0,0,3)
* **CLEANSE_RESULT**: Remove properties that this lambda has introduced as they may cause the logs to drastically increase (optional, default true)
* **CONFIG_FALLBACK**: Whether to fallback to the configuration embedded in the lambda if retrieval from S3 fails (optional, default true)

To implement defaults, a simple way to refresh a subset of the environment variables and reduce the number of global objects used throughout
the codebase the environment variables are all retrieved in a single file, eg. custom/app.js

Opted to use more than the gzip magic number to signal a gzip stream since due to options log-submitter is passing to gzip the entire 10 byte gzip
header is always the same.

### Description of lambda configuration ###

The lambda's configuration is formatted as JSON stored as an object in S3, as a fallback a copy of the JSON is embedded in the lambda package.

To make it possible to not need to change the source code of this lambda when requirements change the configuration includes the use of an
expression language and a basic rule engine. The expression language is very limited and deliberately so, the only control structure available is
the inline if, otherwise the value would likely be lost due to overly complicated expressions.

#### Configuration properties ####

Top level overview of configuration **this configuration documentation needs updating, outputFilters and more has since been added**

```
{
  "eventToStreamMapping": {},
  "inputFormats": {},
  "inputFallback": {},
  "outputFormats": {},
  "configMD5": "",
  "repoCommitId": ""
}
```

Properties

* **eventToStreamMapping**: section for detailing which records are processed by each kinesis delivery stream
* **inputFormats**: section for detailing how to handle particular types of input
* **inputFallback**: section for detailing how to handle a type of input that is not covered under **inputFormats**
* **outputFormats**: section for detailing how to produce a particular type of output, only used if input matched **inputFormats**
* **configMD5**: a property added at build time, value is the MD5 of the configuration checked in to source control
* **repoCommitId**: a property added at build time, value is the SCM repository commit identifier
    * this is used to determine which version of the configuration was used to when processing an event

JSONPath inputFormats.byEventSource.nginx.recordFormats.access_5446

```
{
  "inputFormats": {
    "byEventSource": {
      "nginx": {
        "recordFormats": {
          "access_5446": {
            "description": "",
            "format": "",
            "type": "",
            "eventRecordName": "",
            "confirmMatch": "<jexl expression>",
            "recordToOutputMapping": {
              "<property name>": "<jexl expression>"
            }
          }
        }
      }
    }
  }
}
```

Properties

* **inputFormats**: section for detailing how to handle particular types of input
    * **byEventSource**: section for detailing how to handle particular types of input by event source
        * **nginx**: the property name matches the event source ie. what is producing / logging these events
            * **recordFormats**: section for detailing how to handle all the log formats for this event source
                * **access_5446**: the property name matches the log format name detailed in **fileFormatMapping**
                    * **description**: human readable description of what this section of the configuration is for (optional)
                    * **format**: the log format statement
                        * in the case of type being nginx format definition see [nginx http log format](http://nginx.org/en/docs/http/ngx_http_log_module.html#log_format)
                          and [nginx stream log_format](http://nginx.org/en/docs/stream/ngx_stream_log_module.html#log_format)
                        * in the case of type being regular expression see [javascript regular expression](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_Expressions)
                          and if event source is haproxy [haproxy custom log format](https://cbonte.github.io/haproxy-dconv/1.8/configuration.html#8.2.4)
                    * **type**: the type of log format statement, currently either **nginx format definition** or **regular expression**
                    * **eventRecordName**: name of property to use to store log entry within object (optional, default eventRecord)
                    * **confirmMatch**: [jexl](https://www.npmjs.com/package/jexl) expression used to determine whether input matched log format (optional)
                    * **recordToOutputMapping**: mapping between parsed input and object used in output construction
                        * **&lt;property name&gt;**: name of property to set
                        * **&lt;jexl expression&gt;**: [jexl](https://www.npmjs.com/package/jexl) expression to set property, the parsed input is referenced
                                                       by using the property prefix eventRecord.properties assuming eventRecordName was not used to override eventRecord property name

JSONPath inputFormats.byEventSource.nginx.fileFormatMapping["/var/log/nginx/access.log"]

```
{
  "inputFormats": {
    "byEventSource": {
      "nginx": {
        "fileFormatMapping": {
          "/var/log/nginx/access.log": [ "main" ]
        }
      }
    }
  }
}
```

Properties

* **inputFormats**: section for detailing how to handle particular types of input
    * **byEventSource**: section for detailing how to handle particular types of input by event source
        * **nginx**: the property name matches the event source ie. what is producing / logging these events
            * **recordFormats**: section for detailing how to handle all the log formats for this event source
                * **fileFormatMapping**: section for mapping between log file the event was retrieved from and the log formats
                    * **/var/log/nginx/access.log**: the property name matches the log file location ie. path and file name
                        * section for mapping particular log file to an array of log formats

JSONPath inputFallback.default.transforms.conditions

```
{
  "inputFallback": {
    "default": {
      "transforms": [
        {
          "conditions": [
            {
              "all": [
                {
                  "type": "",
                  "expression": ""
                }
              ],
              "any": [
                {
                  "type": "",
                  "expression": ""
                }
              ]
            }
          ]
        }
      ]
    }
  }
}
```

Properties

* **inputFallback**: section for detailing how to handle a type of input that is not covered under **inputFormats**
    * **default**: section for default fallback transforms
        * **transforms**: section for detailing all the transforms that need to be performed
            * **conditions**: section for detailing the conditions that need to be met to perform particular transformation
                * **all**: section for detailing **all** the conditions that must be met to perform associated action
                    * **type**: type of expression, at the moment only [jexl](https://www.npmjs.com/package/jexl) is supported
                    * **expression**: [jexl](https://www.npmjs.com/package/jexl) expression for the condition
                * **any**: section for detailing **any** condition that if met associated action will then be performed
                    * **type**: type of expression, at the moment only [jexl](https://www.npmjs.com/package/jexl) is supported
                    * **expression**: [jexl](https://www.npmjs.com/package/jexl) expression for the condition

Note: if a combination of **all** and **any** conditions are used then all conditions within **all** must be satisfied and
      one or more conditions within **any** must be satisfied.

JSONPath inputFallback.default.transforms.actions

```
{
  "inputFallback": {
    "default": {
      "transforms": [
        {
          "actions": [
            {
              "type": "",
              "expression": "",
              "dstProperty": ""
            }
          ]
        }
      ]
    }
  }
}
```

Properties

* **inputFallback**: section for detailing how to handle a type of input that is not covered under **inputFormats**
    * **default**: section for default fallback transforms
        * **transforms**: section for detailing all the transforms that need to be performed
            * **actions**: section for detailing a particular transformation
                * **type**: type of expression, at the moment only [jexl](https://www.npmjs.com/package/jexl) is supported
                * **expression**: [jexl](https://www.npmjs.com/package/jexl) expression for the transformation
                * **dstProperty**: property to store the result of the transformation

JSONPath outputFormats.nginx

```
{
  "outputFormats": {
    "nginx": {
      "jsonByInputFormat": {
        "access_5446": {
          "<property name>": <value>
        }
      },
      "jsonByInputSource": {
        "imap.log": {
          "<property name>": <value>
        }
      }
    }
  }
}
```

Properties

* **outputFormats**: section for detailing how to produce a particular type of output, only used if input matched **inputFormats**
    * **nginx**: the property name matches the event source ie. what produced / logged the event
        * **jsonByInputFormat**: section for detailing JSON templates that are to be located by input format
            * **access_5446**: the property name matches the input format
                * **&lt;property name&gt;**: name of property to set in JSON to be output
                * **&lt;value&gt;**: value to assign property, this needs to either be a string, an array or an object (dictionary)
                               - booleans & numbers are not supported by the templating library
        * **jsonByInputSource**: section for detailing JSON templates that are to be located by input source ie. log file name
            * **imap.log**: the property name matches the input source
                * **&lt;property name&gt;**: name of property to set in JSON to be output
                * **&lt;value&gt;**: value to assign property, this needs to either be a string, an array or an object (dictionary)
                               - booleans & numbers are not supported by the templating library

JSONPath outputFormats.nginx.postOperations.conditions

```
{
  "outputFormats": {
    "nginx": {
      "postOperations": [
        "conditions": {
          "all": [
            {
              "type": "",
              "srcObject": "",
              "expression": ""
            }
          ],
          "any": [
            {
              "type": "",
              "srcObject": "",
              "expression": ""
            }
          ]
        }
      ]
    }
  }
}
```

Properties

* **outputFormats**: section for detailing how to produce a particular type of output, only used if input matched **inputFormats**
    * **nginx**: the property name matches the event source ie. what produced / logged the event
        * **postOperations**: section for detailing all the post operations that need to be performed
            * **conditions**: section for detailing the conditions that need to be met to perform particular transformation
                * **all**: section for detailing **all** the conditions that must be met to perform associated action
                    * **type**: type of expression, at the moment only [jexl](https://www.npmjs.com/package/jexl) is supported
                    * **srcObject**: object to use in expression, one of the following **input**, **initialOutput** or **output**
                    * **expression**: [jexl](https://www.npmjs.com/package/jexl) expression for the condition
                * **any**: section for detailing **any** condition that if met associated action will then be performed
                    * **type**: type of expression, at the moment only [jexl](https://www.npmjs.com/package/jexl) is supported
                    * **srcObject**: object to use in expression, one of the following **input**, **initialOutput** or **output**
                    * **expression**: [jexl](https://www.npmjs.com/package/jexl) expression for the condition

JSONPath outputFormats.nginx.postOperations.actions

```
{
  "outputFormats": {
    "nginx": {
      "postOperations": [
        "actions": {
          "type": "",
          "srcObject": "",
          "expression": "",
          "dstProperty": ""
        }
      ]
    }
  }
}
```

Properties

* **outputFormats**: section for detailing how to produce a particular type of output, only used if input matched **inputFormats**
    * **nginx**: the property name matches the event source ie. what produced / logged the event
        * **postOperations**: section for detailing all the post operations that need to be performed
            * **actions**: section for detailing a particular transformation
                * **type**: type of expression, at the moment only [jexl](https://www.npmjs.com/package/jexl) is supported
                * **srcObject**: object to use in expression, one of the following **input**, **initialOutput** or **output**
                * **expression**: [jexl](https://www.npmjs.com/package/jexl) expression for the transformation
                * **dstProperty**: property to store the result of the transformation

### Example complete configuration ###

```
{
  "inputFormats": {
    "byEventSource": {
      "nginx": {
        "recordFormats": {
          "main": {
            "description": "NGINX main log format and mapping to output properties",
            "format": "$remote_addr - $remote_user [$local_time] $request_length",
            "type": "nginx format definition",
            "recordToOutputMapping": {
              "remoteAddress": "eventRecord.properties.remote_addr",
              "username": "eventRecord.properties.remote_user",
              "timestamp": "replace(toISOString(Date(replace(replace(eventRecord.properties.time_local, \":\", \" \"), /.{6}$/, \"Z\"))), /....Z/, replace(eventRecord.properties.time_local, /^.*(...)(..)$/, \"$1:$2\"))",
              "size": "eventRecord.properties.request_length"
            }
          }
        },
        "fileFormatMapping": {
          "/var/log/nginx/access.log": [ "main" ]
        }
      },
      "haproxy": {
        "recordFormats": {
          "log": {
            "description": "HAProxy log format and mapping to output properties",
            "format": "^(?<datetime>\\w+ +\\d+ \\d+:\\d+:\\d+) (?<hostname>[^ ]+)$",
            "type": "regular expression",
            "confirmMatch": "eventRecord.properties.hostname != undefined && eventRecord.properties.hostname != null",
            "recordToOutputMapping": {
              "timestamp": "replace(toISOString(Date(split(eventRecord.collectedAt, \"-\")[0] + \" \" + eventRecord.properties.datetime + \"Z\")), /....Z/, replace(eventRecord.collectedAt, /^.*(.{6})$/, \"$1\"))",
              "hostname": "eventRecord.properties.hostname"
            }
          },
          "catch_all": {
            "description": "HAProxy catch all log format and mapping to output properties",
            "format": "^(?<datetime>\\w+ +\\d+ \\d+:\\d+:\\d+)$",
            "type": "regular expression",
            "recordToOutputMapping": {
              "timestamp": "replace(toISOString(Date(split(eventRecord.collectedAt, \"-\")[0] + \" \" + eventRecord.properties.datetime + \"Z\")), /....Z/, replace(eventRecord.collectedAt, /^.*(.{6})$/, \"$1\"))"
            }
          }
        },
        "fileFormatMapping": {
          "/var/log/haproxy.log": [ "log", "catch_all" ]
        }
      }
    }
  },
  "inputFallback": {
    "default": {
      "transforms": [
        {
          "description": "JSON stringify the property messageInfo",
          "conditions": [
            "all": [
              {
                "type": "jexl",
                "expression": "messageInfo != null && typeof(messageInfo) == \"object\""
              }
            ]
          ],
          "actions": [
            {
              "type": "jexl",
              "expression": "stringify(messageInfo)",
              "dstProperty": "messageInfo"
            }
          ]
        },
        {
          "description": "numericize the property size",
          "conditions": [
            "all": [
              {
                "type": "jexl",
                "expression": "typeof(size) == \"string\" && !isNaN(parseInt(size))"
              }
            ]
          ],
          "actions": [
            {
              "type": "jexl",
              "expression": "parseInt(size)",
              "dstProperty": "size"
            }
          ]
        },
        {
          "description": "copy rhTrxId to trxId",
          "conditions": [
            "all": [
              {
                "type": "jexl",
                "expression": "typeof(rhTrxId) != \"undefined\""
              }
            ]
          ],
          "actions": [
            {
              "type": "jexl",
              "expression": "rhTrxId",
              "dstProperty": "trxId"
            }
          ]
        },
        {
          "description": "where timestamp is a parsable date, construct a date object and generate a timestamp in the format YYYY-MM-DD hh:mm:ss",
          "conditions": [
            "all": [
              {
                "type": "jexl",
                "expression": "!isNaN(dateParse(timestamp))"
              }
            ]
          ],
          "actions": [
            {
              "type": "jexl",
              "expression": "replace(replace(toISOString(Date(timestamp)), \"T\", \" \"), /....Z$/, \"\")",
              "dstProperty": "timestamp"
            }
          ]
        },
        {
          "description": "where timestamp is a string of 14 digits destring, construct a date object and generate a timestamp in the format YYYY-MM-DD hh:mm:ss",
          "conditions": [
            "all": [
              {
                "type": "jexl",
                "expression": "match(timestamp, /^[0-9]{14}$/) != null"
              }
            ]
          ],
          "actions": [
            {
              "type": "jexl",
              "expression": "replace(replace(toISOString(Date(substr(timestamp, 0, 4), parseInt(substr(timestamp, 4, 2)) - 1, substr(timestamp, 6, 2), substr(timestamp, 8, 2), substr(timestamp, 10, 2), substr(timestamp, 12, 2))), \"T\", \" \"), /....Z$/, \"\")",
              "dstProperty": "timestamp"
            }
          ]
        }
      ]
    }
  },
  "outputFormats": {
    "nginx": {
      "jsonByInputSource": {
        "access.log": {
          "sender": {
            "type": "ipAddress",
            "value": "{{remoteAddress}}",
          },
          "username": "{{username}}",
          "timestamp": "{{timestamp}}",
          "size": "{{size}}"
        }
      },
      "postActions": [
        {
          "type": "jexl",
          "expression": "parseInt(size)",
          "dstProperty": "size"
        }
      ]
    },
    "haproxy": {
      "jsonByInputFormat": {
        "log": {
          "timestamp": "{{timestamp}}",
          "hostname": "{{hostname}}"
        },
        "catch_all": {
          "timestamp": "{{timestamp}}"
        }
      }
    }
  }
}
```

### Other configuration files of sorts ###

Check contents of **custom** directory, there are various files ranging from configuration to reusable code that's yet to be made its
own module.

# What this replaces #

The [AWS Serverless Application Repository](https://serverlessrepo.aws.amazon.com/applications) has the following Amazon Data Firehose transformers

* [kinesis-firehose-process-record](https://serverlessrepo.aws.amazon.com/applications/us-east-1/077246666028/kinesis-firehose-process-record)
* [kinesis-firehose-apachelog-to-json](https://serverlessrepo.aws.amazon.com/applications/us-east-1/077246666028/kinesis-firehose-apachelog-to-json)
* [kinesis-firehose-syslog-to-csv](https://serverlessrepo.aws.amazon.com/applications/us-east-1/077246666028/kinesis-firehose-syslog-to-csv)
* [kinesis-firehose-syslog-to-json](https://serverlessrepo.aws.amazon.com/applications/us-east-1/077246666028/kinesis-firehose-syslog-to-json)
* [kinesis-firehose-cloudwatch-logs-processor](https://serverlessrepo.aws.amazon.com/applications/us-east-1/077246666028/kinesis-firehose-cloudwatch-logs-processor)
* [kinesis-firehose-apachelog-to-csv](https://serverlessrepo.aws.amazon.com/applications/us-east-1/077246666028/kinesis-firehose-apachelog-to-csv)
* [kinesis-firehose-process-record-streams-as-source](https://serverlessrepo.aws.amazon.com/applications/us-east-1/077246666028/kinesis-firehose-process-record-streams-as-source)

This project should negate the need for any of these solutions, instead the specifics become configuration for the event-interceptor.

# TODO #

* To migrate away from
    * boolean DEBUG ought to be changed to a log level and look at a logging module suchas https://www.npmjs.com/package/winston
    * it may be possible to do away with the outputFormats section as the combination of recordToOutputMapping and property-name-splitter.js
      I think can accomplish the same result. This would do away with the module json-templates but post operations I expect to remain
* Auditability / Tracability - since the output of the lambda is so highly driven by the expressions provided in the configuration it is
  likely necessary to provide an audit trail on an individual log entry basis how the input resulted in its associated output and later on
  any actions performed ie. PagerDuty alerts
    * Pass around an audit object that would have the log entry being processed along with each expression being evaluated including the
      provided context and resulting output
    * Turning on/off auditing would made available by environment variable, audit logs could be written to S3 using the AWS Request ID for
      ease of lookup
* As an additional option for debugging, instead of debug logs either being on/off instead use an expression to determine whether to
  perform the debug logging. The expression could be handed what would be logged to make the decision.
* Instead of only logging to CloudWatch, for large log entries consider using S3 where the key can include the AWS Request ID for ease of
  lookup
* Create common modules from some of the code currently just written as a bunch of functions and intermingled with the core business logic,
  however for modules to be possible we need to detangle the specifics of the interceptor from the code being moved to a common module
    * json-transformer (while others exist I'm yet to find one that incorporates an EL)
    * log-handler-manager
	* nginx-log-handler
	* haproxy-log-handler
	* fallback-log-handler
	* config-loader
* Create and add the rules engine
    * Keep rules engine configuration separate from the log format configuration as the rules engine would eventually become an independent
      module that this lambda depends on
    * the interceptor with its post operations and fallback transforms includes the basics of a rules engine, I'm inclined to not switch
      away from these rudimentary rules functions in the interceptor (evaluateConditions & performActions) when the full blown rules engine
      is implemented as this separation will avoid a mistake in the rules engine affecting the core interceptor flow. Note: the intention
      is for the interceptor to perform its transform function regardless of the outcome of rules engine's processing
* Add ability to call Slack, PagerDuty with flexibility to include others later like SNS, SQS
* Provide a simple way to test / validate configuration
    * **The migrators arguably address this by providing a way to field test the lambda, it is a heavy handed approach admittedly**
    * Also consider using ajv to confirm all JSON is correctly formed, perform validation at build time as well as lambda execution
    * since the configuration breaks the logic and operations down so much we could write a set of tests where that target each expression,
      provide the required input and confirm the output is as expected
* The majority of current processing is synchronous, for example expressions are evaluated synchronously. Look at creating the async
  counterparts to sync-record-processor.js & sync-log-handlers.js
    * use zlib.unzip instead of zlib.unzipSync
    * use asyncMod instead of sync for loops
    * use jexl.eval instead of jexl.evalSync
* regardless of sync / async look at worker_threads to gain further performance
* clean up property setting functions, could use jexl's Lexer and if it helps store the parsed result to ease the process of setting
  the property at the time performing the actions
    * postOperations
    * performActionOnCondition
    * evaluateConditions
    * setProperty
    * subProperty
* added inputFallback.eventSource and moved inputFallback.transforms to inputFallback.default.transforms but there may be an argument to
  add inputFormats.byEventSource.{event source}.transforms making it possible to optionally use recordFormats + fileFormatMapping or
  transforms or both where recordFormats + fileFormatMapping is processed first. Technically there's no need to use the two together but it
  may help keep configuration / logic clean
* I think we need to move away from the existing of

```
{
  "eventSource": ...,
  "size": ...,
  "trxDuration": ...,
  "rhTrxId": ...,
  "timestamp": ...,
  "messageInfo": ...,
  "eventRecord": {
    "line": ..., // string
    "format": ..., // string
    "properties": {
      ...
    }
  }
}
```

to

```
{
  "invocation": {
    "event": ..., // object
    "context": ... // object
  },
  "record": {
    "index": ..., // integer
    "recordId": ..., //
    "segment": {
      "index": ..., // integer
      "input": {
        "rawData": {
          "eventSource": "",
          "size": ..., // never present in submission from log submitter
          "trxDuration": ..., // never present in submission from log submitter
          "rhTrxId": ..., // never present in submission from log submitter
          "timestamp": ..., // never present in submission from log submitter
          "messageInfo": { // example of messageInfo structure from log submitter
            "srcSrvName": "",
            "srcSrvIP": "",
            "srcLogFile": "",
            "submissionAttempt": "",
            "submittedAt": "",
            "collectedAt": "",
            "trxCtr": ...,
            // property with MD5 of log line - could implement MD5 algorithm in AWK - https://en.wikipedia.org/wiki/MD5 (this may noticeably increase CPU use)
            // instead of properties unencodedLine / base64EncodedLine use two properties - line and encoding where encoding value is either base64 or unencoded
            // "unencodedLine": "" or "base64EncodedLine": ""
          }
        }
      },
      "workingStorage": {
        "rawData": ..., // initially populated with copy of rawData and is then used for subsequent transformations
        "eventRecord": {
          "line": ..., // string
          "format": ..., // string
          "properties": {
            ...
          }
        }
      }
    }
  }
}
```

This will bring several improvements. One is we don't need to worry about eventRecord potentially colliding with the property name of the
event being logged to Universal Logging. Secondly it exposes much more to the rules engine.

This particular structure though introduces some problems, it separates the elements like eventSource through messageInfo from the log
line which appears under eventRecord. The entire object proposed above would need to be exposed as the context to JEXL and then expressions
referencing eventSource through messageInfo would need to prepending with record.segment.data.

Alternatively eventRecord could be moved to being under record.segment and the portion of the object exposed to JEXL could be just
record.segment if considered appropriate. eventSource through messageInfo would then just need to be prepended with data.

Instead of record.segment.data perhaps property should be named record.segment.rawData.

## Rules Egnine(s) ##

### This is all but dead, all that remains alive is the idea to provide hooks where arbitrary code can be executed (most likely for debugging purposes) ###

There has been a variety of thought on the topic of rules engine(s). The latest thinking is we utilize synchronous as well as asynchronous
rules engines and for submission to the asynchronous engine(s) we use a synchronous engine.

Where to place the invocation of the rules engine is also a up for discussion. To date a record by record post transformation (providing pre
and post transformed records) invocation is certainly intended. We may also want

* invocation at the completion of assembling complete output
    * purposes
        * raise alarm if output not in expected format ie. there's not one JSON record per line
        * examine across records not just examining the current record in isolation
* invocation at the initial receipt of the input event - the value of this hook is questionable

### Role / Responsibility ###

The rules engine should not be responsible for any work involved in constructing the output to be returned to Kinesis. While the rules engine
will be used by the interceptor, it is the interceptor's responsibility to handle all record transformations for delivery to Kinesis.

This design means the rules engine can be altered without concern of impacting data being returned to Kinesis. A mistake in the rules engine
can result in alarms not firing, workflows not being triggered but the logs are successfully stored.

### What is meant by synchronous engine ###

Processing is performed inline within the event log interceptor.

### What is meant by asynchronous engine ###

Processing is performed by a separate lambda that is invoked but its result is not waited upon.

The asynchronous engine would be invoked by the synchronous engine perhaps making submissions to an SQS which the asynchronous engine consumes.

Changing this lambda to relying on a rules engine to perform all actions I think would be a wrong move... some reasoning would go well here!
