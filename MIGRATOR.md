# How to migrate from one firehose transformer to another #

The following is an identified AWS anti-pattern, trouble is there seems to be no other way to address the problem.

## Problem ##

The use of Firehose for pushing logs to S3 for reporting via Athena was implemented without consideration of impact on operations
when a new data transformer needs to be rolled out. Ideally all services feeding Firehose would feed at least two Firehoses, one
that's production and another for verifying potential changes intented for production. It's most likely best to accomplish this
by using a Data Stream in conjunction with Delivery Streams and not just Delivery Streams which is the current situation.

However as things stand all services are currently just feeding logs to one Firehose.

In the case a Delivery Stream does not make use of a transformer the noopTransform.js has been created and can be use in
conjunction with what is detailed below to verify there is no adverse affect by introducing the event log interceptor.

## Solution ##

In GNU/Linux terms the following approach is sort of like the tee command which duplicates standard input.

Use a lambda that is instructed to execute other lambdas, the current production lambda and something else. To avoid the
possibility of the comparison of production vs test results taking so long that we fail to return the production response to
Kinesis in time. The 'field tester' lambda that invokes the production lambda, once it has the production response

* invokes the 'field test agent' lambda with the original input event and the production response
* does not await the response of the field test agent, invoke using the Event invocation type
* returns the production response to Kinesis

It's the responsibility of the field test agent to invoke the other lambdas needing to be tested and compare their responses
to what production produced.

## Usage ##

### How to call/invoke field tester ###

Since the event log interceptor is designed to be called via Firehose, its accompanying field tester lambda will be invoked
by Firehose. However there is nothing in the field tester lambda requiring it to be invoked by Firehose, the lambda is
deliberately written to be easily modified to act as a field tester for other lambdas.

### How to configure ###

As this lambda just invokes other lambdas there is not much to configure, at a minimum you need to set the following required
environment variables.

#### Environment variables ####

* **PRODUCTION_LAMBDA**: lambda function name or ARN of current production Firehose transformer (required)
* **AGENT_LAMBDA**: lambda function name or ARN of intended new production Firehose transformer (required)
* **BUCKET**: S3 bucket of where to store input event object when invoking the production lambda has failed (required)
* **PREFIX**: S3 key prefix of where to store input event object when invoking the production lambda has failed (optional,
              default empty string)

### How to call/invoke field test agent ###

You don't need to, the field tester performs the invocation of the field test agent.

### How to configure ###

Just like the field tester, this lambda just invokes other lambdas so there is not much to configure, at a minimum you need
to set the following required environment variables.

What I neglecting to mention is the custom code in the field test agent for comparing the lambda responses.

#### Environment variables ####

* **LAMBDA_A**: lambda function name or ARN of data transformer to test (required)
* **BUCKET**: S3 bucket of where to store input event object when invoking the production lambda has failed (required)
* **PREFIX**: S3 key prefix of where to store input event object when invoking the production lambda has failed (optional,
              default empty string)