/** A resolved element or attribute name. */
                           
                                         
                          
                                 
                         
                                                                          
                       
 

                               
                          
                         
 

/** An explicit `xmlns`/`xmlns:prefix` declaration found on an element. */
                                          
                                                        
                          
                       
 

                             
                           
                          
                                                                                             
                                                                                              
                                                     
                                                   
                             
                      
 

                          
                        
                         
 

                                           

export function xmlElement(
  name          ,
  options    
                                                      
                                
                         
   ,
)             {
  return {
    type: "element",
    name,
    namespaceDeclarations: options?.namespaceDeclarations ?? [],
    attributes: options?.attributes ?? [],
    children: options?.children ?? [],
  };
}

export function xmlText(value        )          {
  return { type: "text", value };
}

/** Concatenates the text content of all direct+nested text-node descendants, in order. */
export function textContent(node            )         {
  let result = "";
  for (const child of node.children) {
    result += child.type === "text" ? child.value : textContent(child);
  }
  return result;
}

/** Finds the first direct child element in namespace `uri` with local name `local`. */
export function findChild(node            , uri        , local        )                         {
  for (const child of node.children) {
    if (child.type === "element" && child.name.uri === uri && child.name.local === local) {
      return child;
    }
  }
  return undefined;
}

/** Finds every direct child element in namespace `uri` with local name `local`. */
export function findChildren(node            , uri        , local        )                        {
  const result               = [];
  for (const child of node.children) {
    if (child.type === "element" && child.name.uri === uri && child.name.local === local) {
      result.push(child);
    }
  }
  return result;
}

/** Returns the value of an unprefixed-local-name attribute in namespace `uri`, if present. */
export function getAttribute(node            , uri        , local        )                     {
  for (const attribute of node.attributes) {
    if (attribute.name.uri === uri && attribute.name.local === local) return attribute.value;
  }
  return undefined;
}
