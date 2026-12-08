/** One `<Varovani>` element: a non-critical, pass-through issue reported by the EET system. */
                             
                            
                        
                                                              
                            
 

                          
                                              
                              
                                                                            
                                        
 

/** The receipt was accepted, signed, and will be stored by the EET system (`<Potvrzeni>`). */
                                                            
                              
                                   
                       
                                                                                  
                        
                                                                      
                              
                                                                                      
                         
                                                                  
                                           
 

/**
 * A successful verification-mode round trip (`overeni: true`), i.e. a `<Chyba>` response with
 * `kod="0"`. No receipt was recorded and the response carries no signature.
 */
                                                                
                                  
                                                                     
                         
                                                                                      
                         
                                                                  
                                           
 

/**
 * The receipt was rejected because of a critical error, or was submitted in verification mode
 * and failed. This is a normal, expected outcome of `submit()`, not a thrown error; per the
 * specification a `<Chyba>` response never carries a signature.
 */
                                                            
                              
                                                        
                        
                                              
                           
                                                                                       
                         
                                                                   
                               
                                                                                      
                         
                                                                  
                                           
 

/** Discriminated result of {@link EetClient.submit}. */
                                                                                                
