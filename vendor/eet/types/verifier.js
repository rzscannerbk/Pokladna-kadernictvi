/**
 * XML digital signature data extracted from a successful (`<Potvrzeni>`) EET response,
 * already parsed and canonicalized by the SDK. All algorithm identifiers have already been
 * checked by the SDK against the fixed set mandated by the EET specification
 * (Exclusive C14N 1.0, SHA-256, RSA-SHA256); a verifier does not need to re-check them, but
 * may inspect them for logging or defense in depth.
 */
                                     
                                                                                         
                                           
                                                                             
                                           
                                                                             
                                      
                                                                                           
                                   
     
                                                                              
                                                                                            
                                                                                              
                                                                                           
                                                                                    
     
                                               
                                                                                        
                                             
                                                                              
                                   
                                                                                           
                                      
 

/** Input passed to a {@link ResponseSignatureVerifier}. */
                                          
                                                                     
                       
                                                                               
                                         
 

/**
 * Mandatory asynchronous adapter that verifies the cryptographic signature of an EET
 * response, together with the validity and trustworthiness of the certificate chain.
 * The SDK has already checked that the signature's algorithms match those mandated by the
 * specification and that the digest matches the signed body; the verifier is responsible for
 * the actual RSA-SHA256 signature check and for deciding whether `signature.certificates`
 * chains up to a trusted root (e.g. the playground or production EET CA).
 *
 * A confirmation is never returned as a successful `accepted` result unless this adapter
 * resolves to `true`.
 */
                                            
                                                               
 
