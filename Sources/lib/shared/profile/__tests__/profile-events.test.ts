// @ts-nocheck

import { InternalSDKEvent } from "com.batch.shared/event/event-names";
import { ProfileKeys } from "com.batch.shared/parameters/keys.profile";
import { ProfileAttributeType, ProfileCustomDataAttributes, ProfileNativeDataAttribute } from "com.batch.shared/profile/profile-data-types";
import { ProfileEventBuilder } from "com.batch.shared/profile/profile-events";

const natives: ProfileNativeDataAttribute[] = [
  {
    key: "email",
    value: "test@batch.com",
  },
  {
    key: "email_marketing",
    value: "subscribed",
  },
  {
    key: "language",
    value: "fr",
  },
  {
    key: "region",
    value: "FR",
  },
  {
    key: "topic_preferences",
    value: ["news", "offers"],
  },
];

const customs: ProfileCustomDataAttributes = {
  label: {
    type: ProfileAttributeType.STRING,
    value: "label",
  },
  longstring: {
    type: ProfileAttributeType.STRING,
    value: "longstring".repeat(30),
  },
  count: {
    type: ProfileAttributeType.INTEGER,
    value: 1,
  },
  price: {
    type: ProfileAttributeType.FLOAT,
    value: 3.45,
  },
  website: {
    type: ProfileAttributeType.URL,
    value: "https://blog.batch.com",
  },
  birthday: {
    type: ProfileAttributeType.DATE,
    value: 1632182400000,
  },
  isPremium: {
    type: ProfileAttributeType.BOOLEAN,
    value: true,
  },
  interests: {
    type: ProfileAttributeType.ARRAY,
    value: new Set(["sport", "cars"]),
  },
};

describe("Profile events", () => {
  describe("Profile Data Changed", () => {
    it("Test event without custom attributes", () => {
      const event = new ProfileEventBuilder().withNativeAttributes(natives).build();
      expect(event.name).toEqual(InternalSDKEvent.ProfileDataChanged);
      expect(event.params).toEqual({
        email: "test@batch.com",
        email_marketing: "subscribed",
        language: "fr",
        region: "FR",
        topic_preferences: ["news", "offers"],
      });
    });
    it("Test event without natives attributes", () => {
      const event = new ProfileEventBuilder().withCustomAttributes(customs).build();
      expect(event.name).toEqual(InternalSDKEvent.ProfileDataChanged);
      expect(event.params).toEqual({
        custom_attributes: {
          "label.s": "label",
          "longstring.s": "longstring".repeat(30),
          "count.i": 1,
          "price.f": 3.45,
          "website.u": "https://blog.batch.com",
          "birthday.t": 1632182400000,
          "ispremium.b": true,
          "interests.a": ["sport", "cars"],
        },
      });
    });
    it("Test event carries sdk_version as a native attribute", () => {
      const event = new ProfileEventBuilder().withNativeAttributes([{ key: "sdk_version", value: "5.2.0" }]).build();
      expect(event.name).toEqual(InternalSDKEvent.ProfileDataChanged);
      expect(event.params).toEqual({ sdk_version: "5.2.0" });
    });
    it("Test event carries sdk_version from system parameters", () => {
      const event = new ProfileEventBuilder().withSystemParameters({ [ProfileKeys.SDKVersion]: "5.2.0" }).build();
      expect(event.name).toEqual(InternalSDKEvent.ProfileDataChanged);
      expect(event.params).toEqual({ sdk_version: "5.2.0" });
    });
    it("Test event with all attributes", () => {
      const event = new ProfileEventBuilder().withCustomAttributes(customs).withNativeAttributes(natives).build();
      expect(event.name).toEqual(InternalSDKEvent.ProfileDataChanged);
      expect(event.params).toEqual({
        email: "test@batch.com",
        email_marketing: "subscribed",
        language: "fr",
        region: "FR",
        topic_preferences: ["news", "offers"],
        custom_attributes: {
          "label.s": "label",
          "longstring.s": "longstring".repeat(30),
          "count.i": 1,
          "price.f": 3.45,
          "website.u": "https://blog.batch.com",
          "birthday.t": 1632182400000,
          "ispremium.b": true,
          "interests.a": ["sport", "cars"],
        },
      });
    });
    it.each(["granted", "denied"])("Test event with email open tracking consent: %s", consent => {
      const event = new ProfileEventBuilder().withNativeAttributes([{ key: "email_open_tracking_consent", value: consent }]).build();
      expect(event.name).toEqual(InternalSDKEvent.ProfileDataChanged);
      expect(event.params).toEqual({ email_open_tracking_consent: consent });
    });
    it("Test event without email open tracking consent omits the key", () => {
      const event = new ProfileEventBuilder().withNativeAttributes(natives).build();
      expect(event.params).not.toHaveProperty("email_open_tracking_consent");
    });
  });
});
