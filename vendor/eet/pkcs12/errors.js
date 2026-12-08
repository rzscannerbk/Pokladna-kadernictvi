import { defineError, isTypedError } from "../error.js";

/** The PFX structure itself couldn't be decoded, or uses a bag/algorithm shape this module doesn't support. */
export const createPkcs12MalformedError = defineError("Pkcs12MalformedError")  
                           
                           
  ();
                                                                                 

/**
 * `MacData` integrity verification failed. In practice this almost always means the password is
 * wrong — a valid PFX with the wrong password fails the MAC check before any bag is even
 * decrypted.
 */
export const createPkcs12InvalidMacError = defineError("Pkcs12InvalidMacError")  
                           
  ();
                                                                                   

/** Every typed error {@link parsePkcs12} can return via `Result`. */
                                                                       

/** Narrows a `Pkcs12Error` (or an arbitrary caught `unknown`) by its `type` discriminant. */
export function isPkcs12Error                               (
  error         ,
  type   ,
)                                             {
  return isTypedError                (error, type);
}
