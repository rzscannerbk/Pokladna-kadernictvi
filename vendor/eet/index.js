/**
 * Public API of `@finitoapp/eet-client`: a low-level, portable TypeScript SDK for sending one
 * EET 2.0 (Elektronická evidence tržeb) `OdeslaniTrzby` data message per call. This entry point
 * is validator-agnostic — it has no opinion on how you produce a branded `EetReceiptData`/
 * `EetHeader`. Pick one: `@finitoapp/eet-client/builtin` (hand-rolled, no dependencies) or
 * `@finitoapp/eet-client/zod` (zod v4 schemas), or write your own. See the README for a full usage
 * example.
 */

export { createEetClient,                } from "./client.js";
export {
  buildTrzbaElement,
  buildUnsignedEnvelope,
  serializeUnsignedRequest,
} from "./core/build-request.js";
export {
  createCryptoKeyResponseSignatureVerifier,
  createCryptoKeySigner,
} from "./core/crypto-adapters.js";
export {                            parseAndVerifyResponse } from "./core/parse-response.js";
                                                            
export {
           
  err,
  getOrNull,
  getOrThrow,
  isErr,
  isOk,
          
  ok,
              
  tryAsync,
  trySync,
} from "./result.js";
export {                        EetEndpoint } from "./types/client.js";
export {
  createEetHttpError,
  createEetMessageTooLargeError,
  createEetNetworkError,
  createEetResponseSchemaError,
  createEetSignatureError,
  createEetSignerError,
  createEetSoapFaultError,
  createEetTimeoutError,
  createEetValidationError,
  createEetXmlError,
                
                       
                    
                               
                       
                              
                         
                      
                         
                       
                          
                   
  isEetError,
} from "./types/errors.js";
                                                                                           
             
         
              
                 
                      
                            
           
           
             
                            
             
                     
                     
                   
                         
             
                           
                                                   
             
                     
                          
                            
                             
