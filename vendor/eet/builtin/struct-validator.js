/**
 * This SDK's hand-rolled runtime validator: a generic, reusable engine for turning a raw,
 * unbranded struct into its branded counterpart, collecting every field-level issue instead of
 * stopping at the first one. It's one possible way to produce the branded types from
 * `core/brand.ts` — an alternative validator (e.g. built on zod) would not use this module at
 * all, it would just need to produce the same branded output types.
 */

                                                   
import { isAllowedAsciiString } from "../core/patterns.js";
import { err, ok,             } from "../result.js";

/** Validates/brands one raw field value, or reports why it's invalid. */
                                                                    

/** A validator for every field of `T`, including optional ones. */
                                                                             

/**
 * Turns a required field validator into one that also accepts an absent (`undefined`) value,
 * passing it through as `undefined` instead of running the wrapped validator.
 */
export function optional   (validator                   )                                {
  return (raw) => (raw === undefined ? ok(undefined) : validator(raw));
}

/**
 * Layers an additional semantic check on top of a validator that already succeeded
 * structurally — for constraints a pattern alone can't express, e.g. that a `dateTime`-shaped
 * string also names a real calendar date/time.
 */
export function refine   (
  validator                   ,
  predicate                       ,
  message        ,
)                    {
  return (raw) => {
    const result = validator(raw);
    if (!result.ok) return result;
    return predicate(result.value) ? result : err(message);
  };
}

/**
 * Validates every field of `input` against `validators`, collecting every issue instead of
 * stopping at the first one. Fields the corresponding validator resolves to `undefined` (i.e.
 * absent optional fields) are omitted from the result entirely, never set to `undefined`
 * explicitly, so branded structs stay compatible with `exactOptionalPropertyTypes`.
 */
export function validateStruct                  (
  input        ,
  validators                     ,
)                               {
  const issues           = [];
  const output                          = {};

  // Casts below are unavoidable: TS can't correlate a dynamic `keyof T` loop with the specific
  // per-field generic type each validator/value actually has.
  for (const key of Object.keys(validators)               ) {
    const validate = validators[key];
    const result = validate((input                           )[key          ]);
    if (!result.ok) {
      issues.push(`${String(key)}: ${result.error}`);
    } else if (result.value !== undefined) {
      output[key          ] = result.value;
    }
  }

  return issues.length > 0 ? err(issues) : ok(output     );
}

const MAX_ECHOED_VALUE_LENGTH = 100;

/**
 * Escapes tab/CR/LF (all allowed by the SDK's ASCII rule, spec 3.1) and truncates before echoing
 * a rejected value back in an error message — otherwise a value containing a literal CR/LF could
 * forge extra log lines wherever a caller logs `error.message` verbatim.
 */
function describeRejectedValue(raw        )         {
  const escaped = raw.replace(
    /[\t\r\n]/g,
    (ch) => ({ "\t": "\\t", "\r": "\\r", "\n": "\\n" })[ch                      ],
  );
  return escaped.length > MAX_ECHOED_VALUE_LENGTH
    ? `${escaped.slice(0, MAX_ECHOED_VALUE_LENGTH)}...`
    : escaped;
}

/** Builds a validator for a branded string that must match `pattern` and the SDK's ASCII rule (spec 3.1). */
export function patternBrand                  (
  pattern        ,
  patternDescription        ,
)                                   {
  return (raw) => {
    if (typeof raw !== "string") return err("is required.");
    if (!isAllowedAsciiString(raw)) {
      return err("contains a character outside the allowed ASCII set (codes 9, 10, 13, 32-126).");
    }
    if (!pattern.test(raw)) {
      return err(
        `value "${describeRejectedValue(raw)}" does not match the format ${patternDescription}.`,
      );
    }
    return ok(raw                    );
  };
}
