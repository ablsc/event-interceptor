# Alternatives #

## Problems with expression language approach ##

- visibility, traceability

## Other approaches ##

- static code generation
    - since the rules are so granular I don't see a major obstacle to generating static code that implements a particular set of
	  rules
	- this approach certainly has pros (ability to modify/inject arbitrary code) and cons (poorly implemented) but compared to
	  the two other alternatives I think this is most favorable and the possible benefit over the express language approach is
	  that it may be noticably faster
- javascript lambda/arrow functions, ie. instead of expressions, lambdas would instead be used from a dynamically loaded JS file
- 'regular' code in a dynamically loaded JS file (provides greater flexibility and arguably makes the implementation more verbose)
    - based on event source pass the log entry to the associated code to be transformed
	- to avoid re-implementing the same helpers for each event source processor, expose common helpers to the processor
	- this approach is similar to what has been implemented for the IHE springboot apps with the handlers

The trouble with both of these approaches is we are taking regular javascript, albeit in the form of a module, and executing it.
This opens the door to the code's author importing a library such as the AWS SDK and gaining access to things they should not be
able to touch.

Restricting what modules can be imported is possible via static code analysis using for example
[ESLint](https://github.com/eslint-community/eslint-plugin-n/blob/master/docs/rules/no-restricted-require.md) or going even further
and running the provided javascript in a [VM](https://www.npmjs.com/package/isolated-vm). However, these are much more heavy weight
approaches compared to jexl and while isolated-vm reports to be secure it is far more complex than jexl and with complexity comes
bugs that turn out to be vulnerabilities.

ESLint or the like would also be required for maintaining consistency between each handler whereas the existing implementation
using jexl inherently enforces consistent record handling.