                                   
                                                                                    
                                                                       
                       
 

export const webCryptoBackend                   = {
  async digest(algorithm, data) {
    return new Uint8Array(await crypto.subtle.digest(algorithm, data                ));
  },
  async hmacSha1(key, data) {
    const imported = await crypto.subtle.importKey(
      "raw",
      key                ,
      { name: "HMAC", hash: "SHA-1" },
      false,
      ["sign"],
    );
    return new Uint8Array(await crypto.subtle.sign("HMAC", imported, data                ));
  },
  randomUuid: () => crypto.randomUUID(),
};

export async function sha256(
  data            ,
  backend                   = webCryptoBackend,
)                      {
  return backend.digest("SHA-256", data);
}
