import {
  CASTKA_PATTERN,
  CZ_EIC_PATTERN,
  DATE_TIME_PATTERN,
  ID_EVID_JEDNOTKY_PATTERN,
  isValidEetDateTime,
  STRING_20_PATTERN,
  STRING_25_PATTERN,
  UUID_PATTERN,
} from "../core/patterns.js";
import { err, ok,             } from "../result.js";
import { createEetValidationError,                         } from "../types/errors.js";
                                                                    
                                                                               
import {
                      
  optional,
  patternBrand,
  refine,
                        
  validateStruct,
} from "./struct-validator.js";

const parseTaxPayerId = patternBrand              (CZ_EIC_PATTERN, "CZEICType (^CZ[0-9]{8,10}$)");
const parseRegisteringUnitIdentifier = patternBrand                             (
  ID_EVID_JEDNOTKY_PATTERN,
  "IdEvidJednotkyType (^[1-9][0-9]{0,8}$, 1-999999999)",
);
const parseString20 = patternBrand            (
  STRING_20_PATTERN,
  "string20 (^[0-9a-zA-Z.,:;/#-_ ]{1,20}$)",
);
const parseString25 = patternBrand            (
  STRING_25_PATTERN,
  "string25 (^[0-9a-zA-Z.,:;/#-_ ]{1,25}$)",
);
const parseEetDateTime = refine(
  patternBrand               (
    DATE_TIME_PATTERN,
    "dateTime with an explicit offset (^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(Z|[+-]\\d\\d:\\d\\d)$)",
  ),
  isValidEetDateTime,
  "is a syntactically valid dateTime but not a real calendar date/time (invalid month, day, hour, minute, second, or UTC offset).",
);
const parseAmount = patternBrand          (
  CASTKA_PATTERN,
  "CastkaType (two decimal places, absolute value < 100000000)",
);
const parseUuid = patternBrand        (UUID_PATTERN, "UUIDType (RFC 9562)");

const parseBoolean                          = (raw) =>
  typeof raw === "boolean" ? ok(raw) : err("is required.");

const receiptValidators                                   = {
  eic_popl: parseTaxPayerId,
  eic_poverujiciho: optional(parseTaxPayerId),
  povereni_vice_popl: optional(parseBoolean),
  id_jednotky: parseRegisteringUnitIdentifier,
  id_pokl: parseString20,
  porad_cis: parseString25,
  dat_trzby: parseEetDateTime,
  celk_trzba: parseAmount,
  urceno_cerp_zuct: optional(parseAmount),
  cerp_zuct: optional(parseAmount),
};

const headerValidators                              = {
  uuid: parseUuid,
  sentAt: parseEetDateTime,
  firstSubmission: parseBoolean,
  verification: parseBoolean,
};

function toValidationError(issues                   )                     {
  return createEetValidationError({
    message: `Invalid receipt data (${issues.length} issue(s)).`,
    issues,
  });
}

/** Validates the `<Data>` portion of a receipt, branding every field on success. */
export function parseEetReceiptData(
  input                     ,
)                                             {
  const result = validateStruct                (input, receiptValidators);
  return result.ok ? result : err(toValidationError(result.error));
}

/** Validates the resolved `<Hlavicka>` values, branding every field on success. */
export function parseHeader(input                )                                        {
  const result = validateStruct           (input, headerValidators);
  return result.ok ? result : err(toValidationError(result.error));
}
