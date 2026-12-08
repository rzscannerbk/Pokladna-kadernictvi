                                                   

/** A taxpayer/authorizing-taxpayer EIC (`CZEICType`, `^CZ[0-9]{8,10}$`). */
                                                     
/** A business premises identifier (`IdEvidJednotkyType`, `^[1-9][0-9]{0,8}$`, 1-999999999). */
                                                                                   
/** `string20`: `^[0-9a-zA-Z.,:;/#\-_ ]{1,20}$`. */
                                                 
/** `string25`: `^[0-9a-zA-Z.,:;/#\-_ ]{1,25}$`. */
                                                 
/** An ISO 8601 date/time with an explicit UTC offset (`dateTime` in the XSD). */
                                                       
/** A normalized decimal amount, exactly two decimal places (`CastkaType`). */
                                             

/**
 * Business data of one recorded receipt (`<Data>` element), as accepted by
 * {@link EetReceiptData}. Property names follow the XML attribute names used by the
 * EET 2.0 XSD (`eic_popl`, `id_pokl`, ...) so they can be cross-referenced directly against
 * the specification. Optional properties must be omitted entirely, not set to `undefined`,
 * so that the SDK never emits an empty attribute.
 *
 * Every field is a branded type, proof that it already passed {@link parseEetReceiptData} —
 * obtain one from a plain, unbranded {@link EetReceiptDataInput} via that function, never by
 * constructing this interface directly.
 *
 * Financial values are normalized decimal strings (not `number`) with exactly two decimal
 * places, matching `CastkaType` in the XSD, so that precision and formatting survive
 * round-tripping through JavaScript. Date/time values are ISO 8601 strings with an explicit
 * UTC offset; the SDK never converts time zones or infers a local one.
 */
                                 
                                            
                                
                                                                          
                                         
                                             
                                        
                                                                         
                                                  
                                                                               
                             
                                                                 
                               
                                                                             
                                  
                                                              
                              
                                                                                   
                                     
                                                                                            
                              
 

/** The raw, unbranded shape of {@link EetReceiptData} — what callers of `submit()` construct. */
                                                      
