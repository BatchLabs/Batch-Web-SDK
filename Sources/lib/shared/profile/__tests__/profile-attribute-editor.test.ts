// @ts-nocheck
import { ProfileAttributeEditor } from "com.batch.shared/profile//profile-attribute-editor";
import { ProfileAttributeType, ProfileNativeAttributeType } from "com.batch.shared/profile//profile-data-types";
import { ProfileDataOperation } from "com.batch.shared/profile/profile-operations";

describe("Profile data editor", () => {
  describe("Custom Attributes", () => {
    it("should not return operations on invalid values", () => {
      const editor = new ProfileAttributeEditor(false);
      editor
        .setAttribute("interests", "")
        .setAttribute("", "")
        .setAttribute(1, 1)
        .setAttribute(undefined, "sports")
        .setAttribute("interests", "stringTooLong".repeat(30))
        .setAttribute("website", {
          type: ProfileAttributeType.URL,
          value: new Date(),
        })
        .setAttribute("nickname", {
          type: ProfileAttributeType.STRING,
          value: new Date(),
        })
        .setAttribute("age", {
          type: ProfileAttributeType.INTEGER,
          value: true,
        })
        .setAttribute("pi", {
          type: ProfileAttributeType.FLOAT,
          value: false,
        })
        .setAttribute("date", {
          type: ProfileAttributeType.DATE,
          value: 1632182400000,
        })
        .setAttribute("exist", {
          type: ProfileAttributeType.BOOLEAN,
          value: "true",
        })
        .setAttribute("exist", {
          type: ProfileAttributeType.BOOLEAN,
          value: Infinity,
        })
        .setAttribute("array", {
          type: ProfileAttributeType.ARRAY,
          value: ["stringTooLong".repeat(30)],
        })
        // Non-array value for typed ARRAY must not throw — it should log and be ignored
        .setAttribute("array", {
          type: ProfileAttributeType.ARRAY,
          value: "not_an_array",
        })
        .addToArray("interests", [""])
        .addToArray("", [""])
        .addToArray(1, [1])
        .addToArray(undefined, ["sports"])
        .addToArray("interests", ["stringTooLong".repeat(30)])
        .removeFromArray("interests", [""])
        .removeFromArray("", [""])
        .removeFromArray(1, [1])
        .removeFromArray(undefined, ["sports"])
        .removeFromArray("interests", ["stringTooLong".repeat(30)]);

      const operations = editor.getOperations();

      expect(operations).toEqual([]);
    });

    it("converts a number given for a typed BOOLEAN attribute", () => {
      const editor = new ProfileAttributeEditor(false);
      editor
        .setAttribute("one", { type: ProfileAttributeType.BOOLEAN, value: 1 })
        .setAttribute("zero", { type: ProfileAttributeType.BOOLEAN, value: 0 })
        .setAttribute("negative", { type: ProfileAttributeType.BOOLEAN, value: -2.5 });

      expect(editor.getOperations()).toEqual([
        { key: "one", operation: ProfileDataOperation.SetAttribute, type: ProfileAttributeType.BOOLEAN, value: true },
        { key: "zero", operation: ProfileDataOperation.SetAttribute, type: ProfileAttributeType.BOOLEAN, value: false },
        { key: "negative", operation: ProfileDataOperation.SetAttribute, type: ProfileAttributeType.BOOLEAN, value: true },
      ]);
    });

    it("ignores only the calls with a non-string array item", () => {
      const editor = new ProfileAttributeEditor(false);
      expect(() =>
        editor
          .setAttribute("untyped", ["a", 1])
          .setAttribute("typed", { type: ProfileAttributeType.ARRAY, value: ["a", null] })
          .addToArray("added", ["a", 1])
          .removeFromArray("removed", ["a", {}])
          .setAttribute("kept", ["B"])
      ).not.toThrow();

      expect(editor.getOperations()).toEqual([
        { key: "kept", operation: ProfileDataOperation.SetAttribute, type: ProfileAttributeType.ARRAY, value: new Set(["B"]) },
      ]);
    });

    it("accepts 26 identical values in addToArray / removeFromArray after dedup", () => {
      const editor = new ProfileAttributeEditor(false);
      editor.addToArray("tags", Array(26).fill("a")).removeFromArray("tags", Array(26).fill("b"));

      const operations = editor.getOperations();

      expect(operations).toEqual([
        { key: "tags", operation: "ADD_TO_ARRAY", value: ["a"] },
        { key: "tags", operation: "REMOVE_FROM_ARRAY", value: ["b"] },
      ]);
    });

    it("can set, remove and clear attributes", () => {
      const editor = new ProfileAttributeEditor(false);
      editor
        .setAttribute("interests", "sports")
        .setAttribute("Hobby", "sports")
        .setAttribute("website", {
          type: ProfileAttributeType.URL,
          value: "https://blog.batch.com",
        })
        .setAttribute("nickname", {
          type: ProfileAttributeType.STRING,
          value: "John63",
        })
        .setAttribute("age", {
          type: ProfileAttributeType.INTEGER,
          value: 1,
        })
        .setAttribute("pi", {
          type: ProfileAttributeType.FLOAT,
          value: 1.11,
        })
        .setAttribute("date", {
          type: ProfileAttributeType.DATE,
          value: new Date("2021-09-21"),
        })
        .removeAttribute("date")
        .setAttribute("exist", {
          type: ProfileAttributeType.BOOLEAN,
          value: true,
        })
        .addToArray("interests", ["sports"])
        .addToArray("Hobby", ["sports"])
        .removeAttribute("interests")
        .addToArray("bio", ["fruits", "vegetables"])
        .removeFromArray("bio", ["fruits", "vegetables"]);

      const operations = editor.getOperations();

      expect(operations).toEqual([
        { key: "interests", operation: "SET_ATTRIBUTE", value: "sports", type: ProfileAttributeType.STRING },
        { key: "hobby", operation: "SET_ATTRIBUTE", value: "sports", type: ProfileAttributeType.STRING },
        { key: "website", operation: "SET_ATTRIBUTE", value: "https://blog.batch.com/", type: ProfileAttributeType.URL },
        { key: "nickname", operation: "SET_ATTRIBUTE", value: "John63", type: ProfileAttributeType.STRING },
        { key: "age", operation: "SET_ATTRIBUTE", value: 1, type: ProfileAttributeType.INTEGER },
        { key: "pi", operation: "SET_ATTRIBUTE", value: 1.11, type: ProfileAttributeType.FLOAT },
        { key: "date", operation: "SET_ATTRIBUTE", value: 1632182400000, type: ProfileAttributeType.DATE },
        { key: "date", operation: "REMOVE_ATTRIBUTE" },
        { key: "exist", operation: "SET_ATTRIBUTE", value: true, type: ProfileAttributeType.BOOLEAN },
        { key: "interests", operation: "ADD_TO_ARRAY", value: ["sports"] },
        { key: "hobby", operation: "ADD_TO_ARRAY", value: ["sports"] },
        { key: "interests", operation: "REMOVE_ATTRIBUTE" },
        { key: "bio", operation: "ADD_TO_ARRAY", value: ["fruits", "vegetables"] },
        { key: "bio", operation: "REMOVE_FROM_ARRAY", value: ["fruits", "vegetables"] },
      ]);
    });

    it("converts a number carried by an explicitly typed STRING attribute", () => {
      const editor = new ProfileAttributeEditor(false);
      editor.setAttribute("nickname", { type: ProfileAttributeType.STRING, value: 42 });

      expect(editor.getOperations()).toEqual([
        { key: "nickname", operation: "SET_ATTRIBUTE", value: "42", type: ProfileAttributeType.STRING },
      ]);
    });

    it("keeps the case of array values, typed or not, as Android and iOS do", () => {
      const editor = new ProfileAttributeEditor(false);
      editor
        .setAttribute("sports", { type: ProfileAttributeType.ARRAY, value: ["Foot", "foot", "Golf"] })
        .setAttribute("os", ["Linux", "linux"])
        .addToArray("tags", ["Foo"])
        .removeFromArray("tags", ["Bar"]);

      expect(editor.getOperations()).toEqual([
        { key: "sports", operation: "SET_ATTRIBUTE", value: new Set(["Foot", "foot", "Golf"]), type: ProfileAttributeType.ARRAY },
        { key: "os", operation: "SET_ATTRIBUTE", value: new Set(["Linux", "linux"]), type: ProfileAttributeType.ARRAY },
        { key: "tags", operation: "ADD_TO_ARRAY", value: ["Foo"] },
        { key: "tags", operation: "REMOVE_FROM_ARRAY", value: ["Bar"] },
      ]);
    });
  });
  describe("Native attributes", () => {
    describe("Email", () => {
      it("Valid email should not return operations when not logged", () => {
        const editor = new ProfileAttributeEditor(false);
        editor.setEmailAddress("test@batch.com");
        expect(editor.getOperations()).toEqual([]);
      });

      it("Valid email should return operations when logged", () => {
        const editor = new ProfileAttributeEditor(true);
        const validEmail = "test@batch.com";
        editor.setEmailAddress(validEmail);
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetEmail,
            key: ProfileNativeAttributeType.EMAIL,
            value: validEmail,
          },
        ]);
      });

      it("Invalid email should not return operations", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setEmailAddress("test@batch");
        expect(editor.getOperations()).toEqual([]);
        editor.setEmailAddress("batch.com");
        expect(editor.getOperations()).toEqual([]);
        editor.setEmailAddress("test@batch.com.");
        expect(editor.getOperations()).toEqual([]);
      });

      it("accepts an email of up to 256 characters", () => {
        const domain = "@batch.com";
        const editor = new ProfileAttributeEditor(true);
        const longest = `${"a".repeat(256 - domain.length)}${domain}`;
        editor.setEmailAddress(longest);
        editor.setEmailAddress(`a${longest}`);
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetEmail,
            key: ProfileNativeAttributeType.EMAIL,
            value: longest,
          },
        ]);
      });
    });

    describe("Email Marketing Subscription", () => {
      it("Valid email marketing subscription", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setEmailMarketingSubscription("subscribed");
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetEmailMarketingSubscriptionState,
            key: ProfileNativeAttributeType.EMAIL_MARKETING,
            value: "subscribed",
          },
        ]);
      });

      it("Invalid email marketing subscription", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setEmailMarketingSubscription("subscribe");
        expect(editor.getOperations()).toEqual([]);
      });
    });

    describe("Email Open Tracking Consent", () => {
      it.each(["granted", "denied"])("Valid email open tracking consent: %s", consent => {
        const editor = new ProfileAttributeEditor(true);
        editor.setEmailOpenTrackingConsent(consent);
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetEmailOpenTrackingConsent,
            key: ProfileNativeAttributeType.EMAIL_OPEN_TRACKING_CONSENT,
            value: consent,
          },
        ]);
      });

      it("Email open tracking consent does not require a logged profile", () => {
        const editor = new ProfileAttributeEditor(false);
        editor.setEmailOpenTrackingConsent("granted");
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetEmailOpenTrackingConsent,
            key: ProfileNativeAttributeType.EMAIL_OPEN_TRACKING_CONSENT,
            value: "granted",
          },
        ]);
      });

      it.each(["GRANTED", "grant", "", null, undefined, true])("Invalid email open tracking consent: %p", consent => {
        const editor = new ProfileAttributeEditor(true);
        editor.setEmailOpenTrackingConsent(consent);
        expect(editor.getOperations()).toEqual([]);
      });
    });

    describe("Language", () => {
      it("Valid language", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setLanguage("fr");
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetLanguage,
            key: ProfileNativeAttributeType.LANGUAGE,
            value: "fr",
          },
        ]);
      });

      it("Null valid language", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setLanguage(null);
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetLanguage,
            key: ProfileNativeAttributeType.LANGUAGE,
            value: null,
          },
        ]);
      });

      it("Invalid language", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setLanguage("f");
        expect(editor.getOperations()).toEqual([]);
      });
    });

    describe("Region", () => {
      it("Valid region", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setRegion("FR");
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetRegion,
            key: ProfileNativeAttributeType.REGION,
            value: "FR",
          },
        ]);
      });
      it("Null valid region", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setRegion(null);
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetRegion,
            key: ProfileNativeAttributeType.REGION,
            value: null,
          },
        ]);
      });
      it("Invalid region", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setLanguage("F");
        expect(editor.getOperations()).toEqual([]);
      });
    });
    describe("Topic Preferences", () => {
      it("Valid topic preferences", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setTopicPreferences(["news", "sports"]);
        editor.addToTopicPreferences(["olympics"]);
        editor.removeFromTopicPreferences(["mangas"]);
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetTopicPreferences,
            key: ProfileNativeAttributeType.TOPIC_PREFERENCES,
            value: ["news", "sports"],
          },
          {
            operation: ProfileDataOperation.AddToTopicPreferences,
            key: ProfileNativeAttributeType.TOPIC_PREFERENCES,
            value: ["olympics"],
          },
          {
            operation: ProfileDataOperation.RemoveFromTopicPreferences,
            key: ProfileNativeAttributeType.TOPIC_PREFERENCES,
            value: ["mangas"],
          },
        ]);
      });
      it("Null valid topic preferences", () => {
        const editor = new ProfileAttributeEditor(true);
        editor.setTopicPreferences(null);
        expect(editor.getOperations()).toEqual([
          {
            operation: ProfileDataOperation.SetTopicPreferences,
            key: ProfileNativeAttributeType.TOPIC_PREFERENCES,
            value: null,
          },
        ]);
      });
      it("Invalid topic preferences", () => {
        const values = [];
        for (let i = 0; i < 26; i++) {
          values.push(`news${i}`);
        }
        const editor = new ProfileAttributeEditor(true);
        editor.setTopicPreferences(["wrong format", "news"]); // wrong format
        editor.setTopicPreferences([]); // empty value
        editor.setTopicPreferences(values); // too many items
        editor.setTopicPreferences(["stringTooLong".repeat(30)]); // items too long
        editor.addToTopicPreferences(["wrong format", "news"]);
        editor.removeFromTopicPreferences(["wrong format", "news"]);
        expect(editor.getOperations()).toEqual([]);
      });
    });
    it("All natives should return operations", () => {
      const editor = new ProfileAttributeEditor(true);
      editor.setEmailAddress("test@batch.com").setEmailMarketingSubscription("subscribed").setLanguage("fr").setRegion("FR");

      const operations = editor.getOperations();

      expect(operations).toEqual([
        {
          operation: ProfileDataOperation.SetEmail,
          key: ProfileNativeAttributeType.EMAIL,
          value: "test@batch.com",
        },
        {
          operation: ProfileDataOperation.SetEmailMarketingSubscriptionState,
          key: ProfileNativeAttributeType.EMAIL_MARKETING,
          value: "subscribed",
        },
        {
          operation: ProfileDataOperation.SetLanguage,
          key: ProfileNativeAttributeType.LANGUAGE,
          value: "fr",
        },
        {
          operation: ProfileDataOperation.SetRegion,
          key: ProfileNativeAttributeType.REGION,
          value: "FR",
        },
      ]);
    });
  });
});
