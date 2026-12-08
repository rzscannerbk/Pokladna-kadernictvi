                                                                     

                                               
                                                          

                                                                                                    
                             
                              
                               
                                                      

/**
 * Creates a typed error factory with an optional payload shape.
 *
 * Example:
 * const createRpcResponseTimeoutError = defineError("RpcResponseTimeoutError")<{
 * 	method: string;
 * }>();
 *
 * const error = createRpcResponseTimeoutError({ method: "ping" });
 * // { type: "RpcResponseTimeoutError", method: "ping" }
 */
export const defineError =
                          (type       ) =>
                                       () =>
    ((shape         ) => ({
      type,
      ...(shape ?? {}),
    }))                               ;

/**
 * Narrows an arbitrary caught `unknown` (or a known error union) to one member of `TError` by its
 * `type` discriminant. Shared by every per-module `isXError` narrower (e.g. `isEetError`,
 * `isCaeetError`) so the runtime check itself lives in one place.
 */
export function isTypedError                                                           (
  error         ,
  type   ,
)                                        {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    (error                     ).type === type
  );
}
