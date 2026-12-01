import { Consts } from "com.batch.shared/constants/user";
import deepClone from "com.batch.shared/helpers/object-deep-clone";
import { isArray, isSet, isString } from "com.batch.shared/helpers/primitive";
import { isNativeOperation } from "com.batch.shared/helpers/typed-attribute";
import { Log } from "com.batch.shared/logger";
import { addToArray, removeFromArray, validateUpdatedTopicPreferences } from "com.batch.shared/profile/profile-data-helper";
import {
  isPartialUpdateArrayObject,
  isProfileNullableStringArrayAttribute,
  ProfileAttributeType,
  ProfileCustomDataAttributes,
  ProfileNativeDataAttribute,
} from "com.batch.shared/profile/profile-data-types";
import { IProfileOperation, ProfileDataOperation } from "com.batch.shared/profile/profile-operations";
import { isMEPAttributeStringArrayNotValid, isMEPAttributeStringNotValid } from "com.batch.shared/profile/user-compat-helper";

/**
 * ProfileDataWriter is responsible for applying operations on custom and native attributes.
 */
export default class ProfileDataWriter {
  /**
   * Whether the Mobile Engagement Platform (MEP) compatibility mode is enabled or not.
   * @private
   */
  private compatModeEnabled: boolean;

  /**
   * Custom attributes to apply operations on.
   * @private
   */
  private customAttributes: ProfileCustomDataAttributes = {};

  /**
   * Native attributes to apply operations on.
   * @private
   */
  private nativeAttributes: ProfileNativeDataAttribute[] = [];

  /**
   * Creates a new ProfileDataWriter instance.
   *
   * @param compatMode Whether the Mobile Engagement Platform (MEP) compatibility mode is enabled or not.
   * @param currentAttributes Custom attributes from IndexedDb (MEP).
   */
  public constructor(compatMode: boolean, currentAttributes?: ProfileCustomDataAttributes) {
    this.compatModeEnabled = compatMode;
    if (currentAttributes) {
      this.customAttributes = deepClone(currentAttributes);
    }
  }

  /**
   * Apply operations on custom attributes.
   *
   * @param operations Operations to apply.
   * @returns The updated custom attributes.
   * @private
   */
  private applyCustomAttributes(operations: IProfileOperation[]): ProfileCustomDataAttributes {
    for (const op of operations) {
      const key = this.normalizeAttributeName(op.key);
      switch (op.operation) {
        case ProfileDataOperation.SetAttribute:
          {
            if (
              this.compatModeEnabled &&
              op.type === ProfileAttributeType.STRING &&
              isString(op.value) &&
              isMEPAttributeStringNotValid(op.value)
            ) {
              Log.warn(
                "User",
                `String attributes can't be null, empty or longer than ${Consts.AttributeStringMaxLengthMEP} characters
                 for the Mobile Engagement Platform (MEP). Ignoring attribute '${op.key}'.`
              );
              continue;
            }
            // Normalize before validating: lowercasing can lengthen a value ("İ" becomes "i̇").
            const value =
              op.type === ProfileAttributeType.ARRAY && isSet(op.value)
                ? new Set(this.normalizeArrayValues(Array.from(op.value)))
                : op.value;
            if (this.compatModeEnabled && isSet(value) && isMEPAttributeStringArrayNotValid(Array.from(value))) {
              Log.warn(
                "User",
                `String array attributes must only have values of type String 
                and must respect the string attribute limitations for the Mobile Engagement Platform (MEP).
                 Ignoring attribute '${op.key}'.`
              );
              continue;
            }
            this.customAttributes[key] = { value, type: op.type };
          }
          break;
        case ProfileDataOperation.AddToArray:
          {
            const values = this.normalizeArrayValues(op.value);
            const targetAttribute = this.customAttributes[key];
            const targetValue = targetAttribute?.value;
            if (this.compatModeEnabled && isMEPAttributeStringArrayNotValid(values)) {
              Log.warn(
                "User",
                `String array attributes must only have values of type String 
                and must respect the string attribute limitations for the Mobile Engagement Platform (MEP).
                 Ignoring attribute '${op.key}'.`
              );
              continue;
            }
            if (isProfileNullableStringArrayAttribute(targetValue)) {
              this.customAttributes[key] = {
                type: ProfileAttributeType.ARRAY,
                value: addToArray(values, targetValue, this.compatModeEnabled),
              };
            }
          }
          break;
        case ProfileDataOperation.RemoveFromArray:
          {
            const values = this.normalizeArrayValues(op.value);
            const targetAttribute = this.customAttributes[key];
            const targetValue = targetAttribute?.value;

            if (this.compatModeEnabled && isMEPAttributeStringArrayNotValid(values)) {
              Log.warn(
                "User",
                `String array attributes must only have values of type String 
                and must respect the string attribute limitations for the Mobile Engagement Platform (MEP).
                 Ignoring attribute '${op.key}'.`
              );
              continue;
            }
            if (isProfileNullableStringArrayAttribute(targetValue)) {
              const updatedArray = removeFromArray(values, targetValue, this.compatModeEnabled);
              if (updatedArray === undefined || updatedArray === null) {
                // Array was explicitly removed, or a full set was emptied: both delete the attribute.
                // The UNKNOWN type keeps the key unsuffixed.
                this.customAttributes[key] = {
                  type: ProfileAttributeType.UNKNOWN,
                  value: null,
                };
              } else {
                this.customAttributes[key] = {
                  type: ProfileAttributeType.ARRAY,
                  value: updatedArray,
                };
              }
            }
          }
          break;
        case ProfileDataOperation.RemoveAttribute:
          {
            this.customAttributes[key] = {
              value: null,
              type: ProfileAttributeType.UNKNOWN,
            };
          }
          break;
        default:
          break;
      }
    }

    const arrayAttributes = Object.values(this.customAttributes).filter(attr => attr.type === ProfileAttributeType.ARRAY);
    if (arrayAttributes.length > Consts.MaxProfileArrayAttributesCount) {
      throw new Error(
        `Custom data cannot hold more than ${Consts.MaxProfileArrayAttributesCount} array attributes. Rolling back transaction.`
      );
    }

    const maxArrayItems = this.compatModeEnabled ? Consts.MaxProfileArrayItemsCompat : Consts.MaxProfileArrayItems;
    const platform = this.compatModeEnabled ? "MEP" : "CEP";

    for (const element of arrayAttributes) {
      const setsToCheck = [];

      if (isSet(element.value)) {
        setsToCheck.push(element.value);
      } else if (isPartialUpdateArrayObject(element.value)) {
        if (isSet(element.value.$add)) {
          setsToCheck.push(element.value.$add);
        }
        if (isSet(element.value.$remove)) {
          setsToCheck.push(element.value.$remove);
        }
      }

      if (setsToCheck.some(set => set.size > maxArrayItems)) {
        throw new Error(`An ARRAY attribute cannot hold more than ${maxArrayItems} items on ${platform}. Rolling back transaction.`);
      }
    }

    if (Object.keys(this.customAttributes).length > Consts.MaxProfileAttributesCount) {
      throw new Error(`Custom data cannot hold more than ${Consts.MaxProfileAttributesCount} attributes. Rolling back transaction.`);
    }

    return this.customAttributes;
  }

  /**
   * Apply operations on native attributes.
   *
   * @param operations Operations to apply.
   * @returns The updated native attributes.
   * @private
   */
  private applyNativeAttributes(operations: IProfileOperation[]): ProfileNativeDataAttribute[] {
    for (const operation of operations) {
      if (isNativeOperation(operation)) {
        switch (operation.operation) {
          case ProfileDataOperation.AddToTopicPreferences:
            {
              const topicPreferences = this.nativeAttributes.find(attr => attr.key === operation.key);
              if (topicPreferences) {
                if (isProfileNullableStringArrayAttribute(topicPreferences.value)) {
                  const updatedTopics = addToArray(operation.value, topicPreferences.value, this.compatModeEnabled);
                  if (validateUpdatedTopicPreferences(updatedTopics)) {
                    topicPreferences.value = updatedTopics;
                  } else {
                    Log.warn(
                      "Profile",
                      `Topic preferences must not be empty or longer than ${Consts.MaxEventArrayItems}.
                       Ignoring operation: ${ProfileDataOperation.AddToTopicPreferences} for values: ${operation.value}`
                    );
                  }
                }
              } else {
                this.nativeAttributes.push({
                  key: operation.key,
                  value: addToArray(operation.value, undefined, this.compatModeEnabled),
                });
              }
            }
            break;
          case ProfileDataOperation.RemoveFromTopicPreferences:
            {
              const topicPreferences = this.nativeAttributes.find(attr => attr.key === operation.key);
              if (topicPreferences) {
                if (isProfileNullableStringArrayAttribute(topicPreferences.value)) {
                  const updatedTopics = removeFromArray(operation.value, topicPreferences.value, this.compatModeEnabled);
                  if (updatedTopics !== undefined) {
                    if (validateUpdatedTopicPreferences(updatedTopics)) {
                      topicPreferences.value = updatedTopics;
                    } else {
                      Log.warn(
                        "Profile",
                        `Topic preferences must not be empty or longer than ${Consts.MaxEventArrayItems}.
                       Ignoring operation: ${ProfileDataOperation.RemoveFromTopicPreferences} for values: ${operation.value}`
                      );
                    }
                  } else {
                    // The set was emptied. The server ignores an empty topic list, so send a reset
                    // instead, or the previous topics would stay.
                    topicPreferences.value = null;
                  }
                }
              } else {
                this.nativeAttributes.push({
                  key: operation.key,
                  value: removeFromArray(operation.value, undefined, this.compatModeEnabled),
                });
              }
            }
            break;
          default:
            {
              const value = isArray(operation.value) ? new Set(operation.value) : operation.value;
              // A set replaces the previous entry for its key: add/remove update the first entry
              // they find, so a second entry would make them edit a value that is never sent.
              const existing = this.nativeAttributes.find(attr => attr.key === operation.key);
              if (existing) {
                existing.value = value;
              } else {
                this.nativeAttributes.push({ key: operation.key, value });
              }
            }
            break;
        }
      }
    }
    return this.nativeAttributes;
  }

  /**
   * Normalize an attribute name.
   *
   * @param attributeName The attribute name to normalize.
   * @returns The normalized attribute name.
   * @private
   */
  private normalizeAttributeName(attributeName: string): string {
    return attributeName.toLowerCase();
  }

  /**
   * Profile array values keep their case, as on Android and iOS.
   * The install data model (MEP) stores them as tags, which the native SDKs lowercase.
   */
  private normalizeArrayValues(values: string[]): string[] {
    return this.compatModeEnabled ? values.map(val => val.toLowerCase()) : values;
  }

  /**
   * Apply operations on custom attributes.
   *
   * @param operations Operations to apply.
   * @returns The updated custom attributes.
   */
  public async applyCustomOperations(operations: IProfileOperation[]): Promise<ProfileCustomDataAttributes> {
    const operationsAttributes: IProfileOperation[] = operations.filter(operation =>
      [
        ProfileDataOperation.SetAttribute,
        ProfileDataOperation.RemoveAttribute,
        ProfileDataOperation.AddToArray,
        ProfileDataOperation.RemoveFromArray,
      ].includes(operation.operation)
    );
    return this.applyCustomAttributes(operationsAttributes);
  }

  /**
   * Apply operations on native attributes.
   *
   * @param operations Operations to apply.
   * @returns The updated native attributes.
   */
  public async applyNativeOperations(operations: IProfileOperation[]): Promise<ProfileNativeDataAttribute[]> {
    const operationsAttributes: IProfileOperation[] = operations.filter(operation =>
      [
        ProfileDataOperation.SetRegion,
        ProfileDataOperation.SetLanguage,
        ProfileDataOperation.SetEmail,
        ProfileDataOperation.SetEmailMarketingSubscriptionState,
        ProfileDataOperation.SetEmailOpenTrackingConsent,
        ProfileDataOperation.SetTopicPreferences,
        ProfileDataOperation.AddToTopicPreferences,
        ProfileDataOperation.RemoveFromTopicPreferences,
      ].includes(operation.operation)
    );
    return this.applyNativeAttributes(operationsAttributes);
  }
}
