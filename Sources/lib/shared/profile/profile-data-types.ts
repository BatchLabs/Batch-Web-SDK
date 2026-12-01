import { isSet } from "com.batch.shared/helpers/primitive";

export enum ProfileAttributeType {
  STRING = "s",
  BOOLEAN = "b",
  INTEGER = "i",
  FLOAT = "f",
  DATE = "t",
  URL = "u",
  ARRAY = "a",
  UNKNOWN = "",
}

export enum ProfileNativeAttributeType {
  EMAIL = "email",
  EMAIL_MARKETING = "email_marketing",
  EMAIL_OPEN_TRACKING_CONSENT = "email_open_tracking_consent",
  PHONE_NUMBER = "phone_number",
  LANGUAGE = "language",
  REGION = "region",
  DEVICE_LANGUAGE = "device_language",
  DEVICE_TIMEZONE = "device_timezone",
  SDK_VERSION = "sdk_version",
  TOPIC_PREFERENCES = "topic_preferences",
}

export type PartialUpdateArrayObject = { $add?: Set<string>; $remove?: Set<string> };
/** JSON form of `PartialUpdateArrayObject`, as `_PROFILE_DATA_CHANGED` and `_FORM_SUBMITTED` carry it. */
export type PartialUpdateObject = { $add?: Array<string>; $remove?: Array<string> };
export function isPartialUpdateArrayObject(value: unknown): value is PartialUpdateArrayObject {
  return value instanceof Object && !Array.isArray(value) && !isSet(value) && value !== null;
}

export type ProfileNullableStringArrayAttribute = Set<string> | PartialUpdateArrayObject | null | undefined;
export function isProfileNullableStringArrayAttribute(value: unknown): value is ProfileNullableStringArrayAttribute {
  return value instanceof Set || isPartialUpdateArrayObject(value) || value === null || value === undefined;
}

export type ProfileDataAttribute = {
  value: string | number | boolean | ProfileNullableStringArrayAttribute | null;
  type: ProfileAttributeType;
};

export type ProfileCustomDataAttributes = {
  [key: string]: ProfileDataAttribute;
};

export type ProfileNativeDataAttribute = {
  key: ProfileNativeAttributeType;
  value: string | ProfileNullableStringArrayAttribute | null;
};
