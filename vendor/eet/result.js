/**
 * Minimal `Result<T, E>` type for recoverable, typed error handling without `throw`/`catch`.
 * Adapted from Evolu's `Result` (https://github.com/evoluhq/evolu), trimmed to what this SDK
 * needs: no `Done`/`NextResult` pull-protocol support, no `allResult`/`mapResult`/`anyResult`
 * collection combinators. Prefer plain imperative code (`if (!result.ok) return result;`) to
 * compose results — see call sites in `core/parse-response.ts` and `client.ts`.
 */

/** A successful {@link Result}. */
                        
                    
                    
 

/** A failed {@link Result}. */
                         
                     
                    
 

/** Either {@link Ok} (success with a value) or {@link Err} (failure with a typed error). */
                                                  

/** Creates an {@link Ok} result. `ok()` is shorthand for `ok(undefined)`. */
                                   
                                           
export function ok   (value    )            {
  return { ok: true, value: value      };
}

/** Creates an {@link Err} result. */
export function err   (error   )                   {
  return { ok: false, error };
}

/** Type guard for {@link Ok} results. */
export function isOk      (result              )                  {
  return result.ok;
}

/** Type guard for {@link Err} results. */
export function isErr      (result              )                   {
  return !result.ok;
}

/**
 * Returns the value of an `Ok` result, or throws if it is an `Err`.
 *
 * Use only where failure should crash the current flow instead of being handled locally (e.g.
 * test setup, module-level constants) — not in ordinary SDK logic, which should check
 * `result.ok` explicitly.
 */
export function getOrThrow      (result              )    {
  if (result.ok) return result.value;
  throw new Error("getOrThrow", { cause: result.error });
}

/** Returns the value of an `Ok` result, or `null` if it is an `Err`. */
export function getOrNull      (result              )           {
  return result.ok ? result.value : null;
}

/**
 * Wraps a synchronous function that may throw, converting the thrown value into a typed `Err`
 * via `mapError`.
 */
export function trySync      (fn         , mapError                       )               {
  try {
    return ok(fn());
  } catch (error) {
    return err(mapError(error));
  }
}

/**
 * Wraps an async function that may throw/reject, converting the rejection into a typed `Err`
 * via `mapError`.
 */
export async function tryAsync      (
  fn                      ,
  mapError                       ,
)                        {
  try {
    return ok(await fn());
  } catch (error) {
    return err(mapError(error));
  }
}
