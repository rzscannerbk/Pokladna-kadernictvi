import { defineError, isTypedError } from "../error.js";

/** Shared optional context carried by most SDK errors. */
                                  
                                           
                                                    
                           
 

/** The receipt or submit options failed local validation and were never sent. */
export const createEetValidationError = defineError("EetValidationError")  
                           
                                     
  ();
                                                                             

/** The fully assembled, signed SOAP envelope exceeds the 12 kB UTF-8 limit. */
export const createEetMessageTooLargeError = defineError("EetMessageTooLargeError")  
                           
                              
                              
  ();
                                                                                       

/** The request could not be sent or no response was received (DNS, TCP, TLS, ...). */
export const createEetNetworkError = defineError("EetNetworkError") 
                                                
 ();
                                                                       

/** The request was aborted or exceeded its configured timeout. */
export const createEetTimeoutError = defineError("EetTimeoutError") 
                                                
 ();
                                                                       

/**
 * The server responded with an unexpected HTTP status and the body was not a recognizable
 * SOAP Fault or EET `Odpoved` response (e.g. a proxy error page).
 */
export const createEetHttpError = defineError("EetHttpError") 
                                                
 ();
                                                                 

/** The server responded with a SOAP Fault instead of an `Odpoved` element. */
export const createEetSoapFaultError = defineError("EetSoapFaultError") 
   
                             
                                
                                  
                     
 ();
                                                                           

/** The response body was not well-formed XML, or used a disallowed construct (DTD, entity). */
export const createEetXmlError = defineError("EetXmlError") 
                                                
 ();
                                                               

/** The response XML did not match the expected EET namespace/structure. */
export const createEetResponseSchemaError = defineError("EetResponseSchemaError") 
                                                
 ();
                                                                                     

/**
 * The response signature is missing, malformed, uses an algorithm other than the ones
 * mandated by the EET specification, fails digest/cryptographic verification, or no
 * `responseSignatureVerifier` was supplied for a response that requires one.
 */
export const createEetSignatureError = defineError("EetSignatureError") 
                                                
 ();
                                                                           

/** The `signer` adapter threw or rejected while producing a certificate or signature. */
export const createEetSignerError = defineError("EetSignerError") 
                                                
 ();
                                                                     

/** Every typed error this SDK can return via `Result` (or throw from `createEetClient`). */
                      
                      
                           
                   
                   
                
                     
               
                          
                     
                   

/** Narrows an `EetError` (or an arbitrary caught `unknown`) by its `type` discriminant. */
export function isEetError                            (
  error         ,
  type   ,
)                                          {
  return isTypedError             (error, type);
}
