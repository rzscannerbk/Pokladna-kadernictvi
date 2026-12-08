import { fetchWithTimeout, MAX_RESPONSE_BYTES } from "../core/http.js";
import { CONTENT_TYPE, SOAP_ACTION } from "../core/namespaces.js";
import { MAX_MESSAGE_BYTES } from "../core/patterns.js";
import { err, ok,             } from "../result.js";
import {
  createEetMessageTooLargeError,
  createEetNetworkError,
  createEetTimeoutError,
                               
                       
                       
} from "../types/errors.js";

                                         
                            
                                               
                        
                                   
                                                                             
                              
 

                                   
                              
                            
                                        
 

/**
 * Sends the signed SOAP envelope over HTTP with the headers mandated by the EET specification
 * (`SOAPAction`, `Content-Type: text/xml; charset=utf-8`), after checking the 12 kB UTF-8 size
 * limit. Never returns an `Err` for a non-2xx HTTP status by itself — that is left to response
 * parsing, since an EET error response can be a normal, well-formed body.
 */
export async function sendSoapRequest(
  options                        ,
)                                                                                                 {
  const bodyBytes = new TextEncoder().encode(options.body);
  if (bodyBytes.length > MAX_MESSAGE_BYTES) {
    return err(
      createEetMessageTooLargeError({
        message: `Signed SOAP envelope is ${bodyBytes.length} bytes, limit is ${MAX_MESSAGE_BYTES} bytes.`,
        byteLength: bodyBytes.length,
        limitBytes: MAX_MESSAGE_BYTES,
      }),
    );
  }

  const result = await fetchWithTimeout(
    {
      url: options.endpoint,
      init: {
        method: "POST",
        headers: {
          "Content-Type": CONTENT_TYPE,
          SOAPAction: `"${SOAP_ACTION}"`,
        },
        body: bodyBytes            ,
      },
      fetchImpl: options.fetchImpl,
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      limitBytes: MAX_RESPONSE_BYTES,
    },
    {
      tooLarge: (message, byteLength, limitBytes) =>
        createEetMessageTooLargeError({ message, byteLength, limitBytes }),
      timeout: (message, cause) => createEetTimeoutError({ message, cause }),
      network: (message, cause) => createEetNetworkError({ message, cause }),
    },
  );
  if (!result.ok) return result;

  const { response, bodyText } = result.value;
  const globalTransactionId = response.headers.get("X-Global-Transaction-Id") ?? undefined;

  return ok({
    httpStatus: response.status,
    bodyText,
    ...(globalTransactionId !== undefined ? { globalTransactionId } : {}),
  });
}
