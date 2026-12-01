// @ts-nocheck
import { afterEach, describe, expect, it } from "@jest/globals";
import BaseSdk from "com.batch.dom/sdk-impl/sdk-base";
import { InternalSDKEvent } from "com.batch.shared/event/event-names";
import EventTracker from "com.batch.shared/event/event-tracker";
import { PublicEvent } from "com.batch.shared/event/public-event";
import { ISerializableEvent } from "com.batch.shared/event/serializable-event";
import { Delay } from "com.batch.shared/helpers/timed-promise";
import { LocalEventBus } from "com.batch.shared/local-event-bus";
import LocalSDKEvent from "com.batch.shared/local-sdk-events";
import { Log } from "com.batch.shared/logger";
import { ProbationManager } from "com.batch.shared/managers/probation-manager";
import { ProfileKeys } from "com.batch.shared/parameters/keys.profile";
import ParameterStore from "com.batch.shared/parameters/parameter-store";
import { IndexedDbMemoryMock } from "com.batch.shared/persistence/__mocks__/indexed-db-memory-mock";
import { ProfilePersistence } from "com.batch.shared/persistence/profile";
import { UserDataPersistence } from "com.batch.shared/persistence/user-data";
import { ProfileAttributeEditor } from "com.batch.shared/profile/profile-attribute-editor";
import { ProfileAttributeType } from "com.batch.shared/profile/profile-data-types";
import { ProfileModule } from "com.batch.shared/profile/profile-module";
import { ProfileDataOperation } from "com.batch.shared/profile/profile-operations";
import { MockWebserviceExecutor } from "com.batch.shared/test-utils/mock-webservice-executor";
import { IWebserviceExecutor } from "com.batch.shared/webservice/executor";

import { SDK_VERSION } from "../../../../config";

jest.mock("com.batch.shared/persistence/profile");
jest.mock("com.batch.shared/persistence/user-data");
jest.mock("com.batch.shared/event/event-tracker");

const webserviceExecutor = new MockWebserviceExecutor({ action: "OK" });

class MockedEventTracker extends EventTracker {
  public track: (event: ISerializableEvent) => void;
  public events: ISerializableEvent[] = [];

  public constructor(trackerWebserviceExecutor: IWebserviceExecutor) {
    super(true, trackerWebserviceExecutor);
    this.track = jest.fn((event: ISerializableEvent) => {
      this.events.push(event);
    });
  }
}

async function initProfileModule(): Promise<{ profileModule: ProfileModule; eventTracker: MockedEventTracker }> {
  const probationManager = new ProbationManager(await ParameterStore.getInstance());
  const persistence = await UserDataPersistence.getInstance();
  const profilePersistence = await ProfilePersistence.getInstance();
  await profilePersistence.setData("di", "test_installation_id");
  const eventTracker = new MockedEventTracker(webserviceExecutor);
  return { profileModule: new ProfileModule(probationManager, persistence, webserviceExecutor, eventTracker, null), eventTracker };
}

describe("Profile Module", () => {
  afterEach(async () => {
    LocalEventBus._resetForTests();
    (await (UserDataPersistence.getInstance() as unknown as Promise<IndexedDbMemoryMock>))._resetForTests();
    (await (ProfilePersistence.getInstance() as unknown as Promise<IndexedDbMemoryMock>))._resetForTests();
  });

  describe("Profile Data Editor", () => {
    it("ProfileDataChanged triggered once with every changed system param", async () => {
      // On a fresh install the three watched params all change at once: they must be coalesced into a single event.
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          device_language: "en-US",
          device_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          sdk_version: SDK_VERSION,
        },
      });
      const { eventTracker } = await initProfileModule();
      await Delay(300);
      expect(eventTracker.track).toHaveBeenCalledTimes(1);
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged event NOT triggered when empty", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setAttribute("label", "");
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {},
      });
      expect(eventTracker.track).not.toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged event triggered when custom data change", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setAttribute("label", "test");
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: { custom_attributes: { "label.s": "test" } },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged event triggered when native data change", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setLanguage("fr");
        editor.setRegion("FR");
        editor.setEmailMarketingSubscription("subscribed");
        editor.setTopicPreferences(["sport", "cars"]);
        editor.addToTopicPreferences(["boats"]);
        editor.removeFromTopicPreferences(["cars"]);
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: { language: "fr", region: "FR", email_marketing: "subscribed", topic_preferences: ["sport", "boats"] },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged event carries email open tracking consent", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setEmailMarketingSubscription("subscribed");
        editor.setEmailOpenTrackingConsent("denied");
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: { email_marketing: "subscribed", email_open_tracking_consent: "denied" },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged event ignores an invalid email open tracking consent", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setLanguage("fr");
        editor.setEmailOpenTrackingConsent("yes");
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: { language: "fr" },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged event triggered when custom and native data change", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setLanguage("fr");
        editor.setRegion("FR");
        editor.setEmailAddress("test@batch.com"); // should not be sent since logged out
        editor.setEmailMarketingSubscription("subscribed");
        editor.setTopicPreferences(["sport", "cars"]);
        editor.addToTopicPreferences(["boats"]);
        editor.removeFromTopicPreferences(["cars"]);
        editor.setAttribute("label", "test");
        editor.setAttribute("price", 10);
        editor.setAttribute("interests", ["sport", "cars", "boats"]);
        editor.addToArray("os", ["linux"]);
        editor.removeFromArray("os", ["windows"]);
        editor.addToArray("cars", ["honda"]);
        editor.removeFromArray("games", ["aoe2"]);
        editor.removeAttribute("key_not_suffixed"); // key should not be suffixed since we do not know the type
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          language: "fr",
          region: "FR",
          email_marketing: "subscribed",
          topic_preferences: ["sport", "boats"],
          custom_attributes: {
            "label.s": "test",
            "price.i": 10,
            "interests.a": ["sport", "cars", "boats"],
            "os.a": { $add: ["linux"], $remove: ["windows"] },
            "cars.a": { $add: ["honda"] },
            "games.a": { $remove: ["aoe2"] },
            key_not_suffixed: null,
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - set array attribute", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setTopicPreferences(["windows"]);
        editor.setAttribute("os", ["windows"]);
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: ["windows"],
          custom_attributes: {
            "os.a": ["windows"],
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - remove array attribute", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setTopicPreferences(null);
        editor.removeAttribute("os");
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: null,
          custom_attributes: {
            os: null,
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - partial update array attribute", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.addToTopicPreferences(["windows"]);
        editor.removeFromTopicPreferences(["linux"]);
        editor.addToArray("os", ["windows"]);
        editor.removeFromArray("os", ["linux"]);
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: {
            $add: ["windows"],
            $remove: ["linux"],
          },
          custom_attributes: {
            "os.a": {
              $add: ["windows"],
              $remove: ["linux"],
            },
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - double partial update array attribute", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.addToTopicPreferences(["windows"]);
        editor.addToTopicPreferences(["macos"]);
        editor.removeFromTopicPreferences(["linux"]);
        editor.removeFromTopicPreferences(["ubuntu"]);
        editor.addToArray("os", ["windows"]);
        editor.addToArray("os", ["macos"]);
        editor.removeFromArray("os", ["linux"]);
        editor.removeFromArray("os", ["ubuntu"]);
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: {
            $add: ["windows", "macos"],
            $remove: ["linux", "ubuntu"],
          },
          custom_attributes: {
            "os.a": {
              $add: ["windows", "macos"],
              $remove: ["linux", "ubuntu"],
            },
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - set array attribute then remove item", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setTopicPreferences(["sport", "cars", "boats"]);
        editor.removeFromTopicPreferences(["boats"]);
        editor.setAttribute("interests", ["sport", "cars", "boats"]);
        editor.removeFromArray("interests", ["boats"]);
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: ["sport", "cars"],
          custom_attributes: {
            "interests.a": ["sport", "cars"],
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - removing item from removed array attribute", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setTopicPreferences(null);
        editor.removeFromTopicPreferences(["windows"]);
        editor.removeAttribute("os");
        editor.removeFromArray("os", ["windows"]);
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: null,
          custom_attributes: {
            os: null,
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - adding item from removed array attribute", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setTopicPreferences(null);
        editor.addToTopicPreferences(["windows"]);
        editor.removeAttribute("os");
        editor.addToArray("os", ["windows"]);
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: ["windows"],
          custom_attributes: {
            "os.a": ["windows"],
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - emptying an array set in the same editor deletes the attribute", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setAttribute("k", ["a"]);
        editor.removeFromArray("k", ["a"]);
      });
      expect(eventTracker.track).toHaveBeenCalledWith(
        expect.objectContaining({ name: InternalSDKEvent.ProfileDataChanged, params: { custom_attributes: { k: null } } })
      );
    });

    it("ProfileDataChanged - remove attribute, add then remove the same item keeps the delete", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.removeAttribute("k");
        editor.addToArray("k", ["a"]);
        editor.removeFromArray("k", ["a"]);
      });
      expect(eventTracker.track).toHaveBeenCalledWith(
        expect.objectContaining({ name: InternalSDKEvent.ProfileDataChanged, params: { custom_attributes: { k: null } } })
      );
    });

    it("ProfileDataChanged - removing an item from a removed attribute keeps the delete", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.removeAttribute("k");
        editor.removeFromArray("k", ["a"]);
      });
      expect(eventTracker.track).toHaveBeenCalledWith(
        expect.objectContaining({ name: InternalSDKEvent.ProfileDataChanged, params: { custom_attributes: { k: null } } })
      );
    });

    it("ProfileDataChanged - emptying a topic preferences set resets them", async () => {
      // The server ignores an empty topic list, so emptying the set must send a reset.
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setTopicPreferences(["sport"]);
        editor.removeFromTopicPreferences(["sport"]);
      });
      expect(eventTracker.track).toHaveBeenCalledWith(
        expect.objectContaining({ name: InternalSDKEvent.ProfileDataChanged, params: { topic_preferences: null } })
      );
    });

    it("ProfileDataChanged - reset, add then remove the same topic keeps the reset", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setTopicPreferences(null);
        editor.addToTopicPreferences(["sport"]);
        editor.removeFromTopicPreferences(["sport"]);
      });
      expect(eventTracker.track).toHaveBeenCalledWith(
        expect.objectContaining({ name: InternalSDKEvent.ProfileDataChanged, params: { topic_preferences: null } })
      );
    });

    it("ProfileDataChanged - add then remove the same item keeps only the removal", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.addToTopicPreferences(["a"]);
        editor.removeFromTopicPreferences(["a"]);
        editor.addToArray("k", ["a"]);
        editor.removeFromArray("k", ["a"]);
      });
      expect(eventTracker.track).toHaveBeenCalledWith(
        expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: { $remove: ["a"] },
            custom_attributes: { "k.a": { $remove: ["a"] } },
          },
        })
      );
    });

    it("ProfileDataChanged - remove then add the same item keeps only the addition", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.removeFromTopicPreferences(["a"]);
        editor.addToTopicPreferences(["a"]);
        editor.removeFromArray("k", ["a"]);
        editor.addToArray("k", ["a"]);
      });
      expect(eventTracker.track).toHaveBeenCalledWith(
        expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: { $add: ["a"] },
            custom_attributes: { "k.a": { $add: ["a"] } },
          },
        })
      );
    });

    it("ProfileDataChanged - cancelling one added item leaves the others untouched", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.addToTopicPreferences(["a", "b"]);
        editor.removeFromTopicPreferences(["a"]);
        editor.addToArray("k", ["a", "b"]);
        editor.removeFromArray("k", ["a"]);
      });
      expect(eventTracker.track).toHaveBeenCalledWith(
        expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: { $add: ["b"], $remove: ["a"] },
            custom_attributes: { "k.a": { $add: ["b"], $remove: ["a"] } },
          },
        })
      );
    });

    it("ProfileDataChanged - Add to array then re-set new attribute", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.addToTopicPreferences(["windows"]);
        editor.setTopicPreferences(["linux"]);
        editor.addToArray("os", ["windows"]);
        editor.setAttribute("os", "linux");
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: ["linux"],
          custom_attributes: {
            "os.s": "linux",
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - Add to array then remove it", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.addToTopicPreferences(["windows"]);
        editor.setTopicPreferences(null);
        editor.addToArray("os", ["windows"]);
        editor.removeAttribute("os");
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          topic_preferences: null,
          custom_attributes: {
            os: null,
          },
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - a non-string array item drops only that call", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setAttribute("untyped", ["a", 1]);
        editor.setAttribute("typed", { type: ProfileAttributeType.ARRAY, value: ["a", 1] });
        editor.addToArray("added", ["a", 1]);
        editor.removeFromArray("removed", ["a", 1]);
        editor.setAttribute("kept", "value");
        editor.setLanguage("fr");
      });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: {
          custom_attributes: {
            "kept.s": "value",
          },
          language: "fr",
        },
      });
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("ProfileDataChanged - a call on the editor after the callback is ignored with a warning", async () => {
      const warn = jest.spyOn(Log, "warn");
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      let escapedEditor: ProfileAttributeEditor | undefined;
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setAttribute("kept", "value");
        escapedEditor = editor;
      });
      expect(() => escapedEditor?.setAttribute("late", "value")).not.toThrow();
      expect(escapedEditor?.getOperations()).toEqual([
        expect.objectContaining({ key: "kept", operation: ProfileDataOperation.SetAttribute }),
      ]);
      expect(warn).toHaveBeenCalledWith(
        "Profile Attribute Editor",
        expect.stringContaining("can't be used once the edit() callback has ended")
      );
      expect(eventTracker.track).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it("ProfileDataChanged triggered when payload is ~20 kB", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();

      (eventTracker.track as jest.Mock).mockClear();

      // 3 array attributes × 25 items × 260-char strings ≈ 20 kB, well under the 25 kB limit
      const validArray = Array.from({ length: 25 }, (_, i) => "a".repeat(256) + `_${String(i).padStart(3, "0")}`);
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setAttribute("arr_0", validArray);
        editor.setAttribute("arr_1", validArray);
        editor.setAttribute("arr_2", validArray);
      });

      expect(eventTracker.track).toHaveBeenCalledWith(expect.objectContaining({ name: InternalSDKEvent.ProfileDataChanged }));
    });

    it("ProfileDataChanged NOT triggered when payload exceeds 25 kB", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();

      // Clear events from initialization (system param changed events)
      (eventTracker.track as jest.Mock).mockClear();

      // 4 array attributes × 25 items × 300-char strings serializes above 25 kB
      const largeArray = Array.from({ length: 25 }, (_, i) => "a".repeat(296) + `_${String(i).padStart(3, "0")}`);
      await profile.edit((editor: ProfileAttributeEditor) => {
        editor.setAttribute("arr_0", largeArray);
        editor.setAttribute("arr_1", largeArray);
        editor.setAttribute("arr_2", largeArray);
        editor.setAttribute("arr_3", largeArray);
      });

      expect(eventTracker.track).not.toHaveBeenCalledWith(expect.objectContaining({ name: InternalSDKEvent.ProfileDataChanged }));
      // No events at all: custom attr operations don't produce compat events
      expect(eventTracker.track).not.toHaveBeenCalled();
    });

    describe("Topic Preferences", () => {
      it("ProfileDataChanged - set topic preferences", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setTopicPreferences(["sport", "Cars", "boats"]);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: ["sport", "cars", "boats"],
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("ProfileDataChanged - remove topic preferences", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setTopicPreferences(null);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: null,
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("ProfileDataChanged - partial update topic preferences", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.addToTopicPreferences(["Sport"]);
          editor.removeFromTopicPreferences(["Boats"]);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: {
              $add: ["sport"],
              $remove: ["boats"],
            },
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("ProfileDataChanged - setting topic preferences twice then adding keeps the addition", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setTopicPreferences(["a"]);
          editor.setTopicPreferences(["b"]);
          editor.addToTopicPreferences(["c"]);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: ["b", "c"],
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("ProfileDataChanged - setting topic preferences twice then removing applies to the last set", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setTopicPreferences(["a", "b"]);
          editor.setTopicPreferences(["b", "c"]);
          editor.removeFromTopicPreferences(["b"]);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: ["c"],
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("ProfileDataChanged - set annd remove topic preferences", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setAttribute("some_string", "mystring");
          editor.setTopicPreferences(["sport"]);
          editor.removeFromTopicPreferences(["sport"]);
        });
        // Emptying the set sends a reset, since the server ignores an empty topic list
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            custom_attributes: {
              "some_string.s": "mystring",
            },
            topic_preferences: null,
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("ProfileDataChanged - ignore when directly set more than 25 items", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        const topics = new Array(26).fill(0).map((_, i) => `topic_${i}`);
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setAttribute("some_string", "mystring");
          editor.setTopicPreferences(topics);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            custom_attributes: {
              "some_string.s": "mystring",
            },
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("ProfileDataChanged - ignore  more than 25 items", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        const topics = new Array(24).fill(0).map((_, i) => `topic_${i}`);
        const additionalTopics = new Array(2).fill(0).map((_, i) => `add_topic_${i}`);
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setAttribute("some_string", "mystring");
          editor.setTopicPreferences(topics);
          editor.addToTopicPreferences(additionalTopics);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: topics,
            custom_attributes: {
              "some_string.s": "mystring",
            },
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });
      it("ProfileDataChanged - ignore partially set more than 25 items", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        const topics = new Array(24).fill(0).map((_, i) => `topic_${i}`);
        const additionalTopics = new Array(2).fill(0).map((_, i) => `add_topic_${i}`);
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setAttribute("some_string", "mystring");
          editor.addToTopicPreferences(topics);
          editor.addToTopicPreferences(additionalTopics);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: {
              $add: topics,
            },
            custom_attributes: {
              "some_string.s": "mystring",
            },
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });
      it("ProfileDataChanged - ignore partially remove more than 25 items", async () => {
        const { profileModule, eventTracker } = await initProfileModule();
        const profile = await profileModule.get();
        const topics = new Array(24).fill(0).map((_, i) => `topic_${i}`);
        const additionalTopics = new Array(2).fill(0).map((_, i) => `add_topic_${i}`);
        await profile.edit((editor: ProfileAttributeEditor) => {
          editor.setAttribute("some_string", "mystring");
          editor.removeFromTopicPreferences(topics);
          editor.removeFromTopicPreferences(additionalTopics);
        });
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: {
            topic_preferences: {
              $remove: topics,
            },
            custom_attributes: {
              "some_string.s": "mystring",
            },
          },
        });
        expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });
    });
  });

  describe("Profile Identify", () => {
    it("ProfileIdentify Login (with custom_id)", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.identify({ customId: "test_custom_identifier" });
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileIdentify,
        params: {
          identifiers: {
            custom_id: "test_custom_identifier",
            install_id: "test_installation_id",
          },
        },
      });
      await Delay(100);
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });
    it("ProfileIdentify Logout (without custom_id) - null", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.identify(null);
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileIdentify,
        params: {
          identifiers: {
            install_id: "test_installation_id",
          },
        },
      });
      await Delay(100);
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });
    it("ProfileIdentify Logout (without custom_id) - undefined", async () => {
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();
      await profile.identify();
      const expectedTrackedEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileIdentify,
        params: {
          identifiers: {
            install_id: "test_installation_id",
          },
        },
      });
      await Delay(200);
      expect(eventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
    });

    it("Identify should be a string", async () => {
      const { profileModule } = await initProfileModule();
      const profile = await profileModule.get();
      await expect(() => profile.identify({ customId: 3 })).rejects.toThrow(
        new Error("Custom identifier must be a string and can’t be longer than 512 characters.")
      );
    });

    it("Identify can't be longer than 512", async () => {
      const { profileModule } = await initProfileModule();
      const profile = await profileModule.get();
      const customId =
        "1bKSn7Y9TtgDaCN5zfnLFKiF7vByKrW0TFIM58Fm5LNuITK8abzNZvh1abUtfpL56tLxFvVVzOQD2fRLYZJAKyaWSl67JQFkT88Ct10cVrW95kFUtvq4" +
        "D5LRwMguHpzeSrh4nQMzOlhlClRGB2lR5PlbdTHY8Ybm7cYmelKvBUnPUR2VjpRzqrT6qCv0aXOBV9PLZ7uttqMR9t7NeGbMD3kQn3xubSJV06H4aoVguv" +
        "T1qGxSADV2m7JcUhaGLyLB9fATuGNdmf1vmP6d45RFIL3w6AeLBkxX9haQo8adZBJBjgZguhqVkA06xYrh7aDMsiw8d8pVQxKw5l4iIa0LDWOMiv2De3ZZQv" +
        "lGKt7SEXN39MW0kQR7Xu8zsaXp75bTj9iGKWKnSjXBs8js5FfG1RRPrrsricFcg7COrXoMSPAZAjVUBrtXIH4TMzyvjSB3d9q4Yb69LnDuElUB6UTRf60bKbY" +
        "ck8LhglY9q7yLzI2RhjtsZ2rX3OTeG4h00HgHA";
      await expect(() => profile.identify({ customId })).rejects.toThrow(
        new Error("Custom identifier must be a string and can’t be longer than 512 characters.")
      );
    });

    it("Identify is blocklisted", async () => {
      const { profileModule } = await initProfileModule();
      const profile = await profileModule.get();
      const customId = "undefined";
      await expect(() => profile.identify({ customId })).rejects.toThrow(
        new Error(
          "Identify method called with a blocklisted identifier: `undefined`, Please ensure you have correctly implemented the API."
        )
      );
    });
  });

  describe("Migration Configuration Tests", () => {
    beforeEach(async () => {
      EventTracker.mockClear();
    });
    describe("Custom ID Migration", () => {
      beforeEach(async () => {
        const profilePersistence = await ProfilePersistence.getInstance();
        await profilePersistence.setData(ProfileKeys.InstallationID, "test_auto_installation_id");
        await profilePersistence.setData(ProfileKeys.CustomIdentifier, "test_auto_custom_identifiers");
      });
      it("Auto identify event should be sent when no specific configuration", async () => {
        const sdk = new BaseSdk();
        await sdk.setup({
          apiKey: "DEV12345",
          authKey: "1.test",
        });
        LocalEventBus.emit(LocalSDKEvent.ProjectChanged, { old: null, new: "project_1234467898" }, false);
        await Delay(100);
        const mockedEventTracker: EventTracker = EventTracker.mock.instances[0];
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileIdentify,
          params: {
            identifiers: {
              install_id: "test_auto_installation_id",
              custom_id: "test_auto_custom_identifiers",
            },
          },
        });
        expect(mockedEventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("Auto identify event should be sent with specific configuration", async () => {
        const sdk = new BaseSdk();
        await sdk.setup({
          apiKey: "DEV12345",
          authKey: "1.test",
          migrations: {
            v4: {
              customID: true,
            },
          },
        });
        LocalEventBus.emit(LocalSDKEvent.ProjectChanged, { old: null, new: "project_1234467898" }, false);
        await Delay(100);
        const mockedEventTracker: EventTracker = EventTracker.mock.instances[0];
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileIdentify,
          params: {
            identifiers: {
              install_id: "test_auto_installation_id",
              custom_id: "test_auto_custom_identifiers",
            },
          },
        });
        expect(mockedEventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });

      it("Auto identify event should NOT be sent with specific configuration", async () => {
        const sdk = new BaseSdk();
        await sdk.setup({
          apiKey: "DEV12345",
          authKey: "1.test",
          migrations: {
            v4: {
              customID: false,
            },
          },
        });
        LocalEventBus.emit(LocalSDKEvent.ProjectChanged, { old: null, new: "project_1234467898" }, false);
        await Delay(100);
        const mockedEventTracker: EventTracker = EventTracker.mock.instances[0];
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileIdentify,
          params: {
            identifiers: {
              install_id: "test_auto_installation_id",
              custom_id: "test_auto_custom_identifiers",
            },
          },
        });
        expect(mockedEventTracker.track).not.toHaveBeenCalledWith(expectedTrackedEvent);
      });
      it("Auto identify event should not be sent when cuid is not a string", async () => {
        const profilePersistence = await ProfilePersistence.getInstance();
        await profilePersistence.setData(ProfileKeys.CustomIdentifier, 123456789);
        const sdk = new BaseSdk();
        await sdk.setup({
          apiKey: "DEV12345",
          authKey: "1.test",
        });
        LocalEventBus.emit(LocalSDKEvent.ProjectChanged, { old: null, new: "project_1234467898" }, false);
        await Delay(100);
        const mockedEventTracker: EventTracker = EventTracker.mock.instances[0];
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileIdentify,
          params: {
            identifiers: {
              install_id: "test_auto_installation_id",
              custom_id: 123456789,
            },
          },
        });
        expect(mockedEventTracker.track).not.toHaveBeenCalledWith(expectedTrackedEvent);
      });
    });

    describe("Custom Data Migration", () => {
      beforeEach(async () => {
        const profilePersistence = await ProfilePersistence.getInstance();
        await profilePersistence.setData(ProfileKeys.UserLanguage, "de");
        await profilePersistence.setData(ProfileKeys.UserRegion, "DE");
        const userDataPersistence = await UserDataPersistence.getInstance();
        await userDataPersistence.setData("attributes", {
          age: { type: "i", value: 32 },
          car: { type: "s", value: "BMW" },
          michel: { type: "a", value: ["C'est", "le", "bresil"] },
        });
      });

      it("Profile Data Changed should be sent without specific configuration", async () => {
        const sdk = new BaseSdk();
        await sdk.setup({
          apiKey: "DEV12345",
          authKey: "1.test",
        });
        LocalEventBus.emit(LocalSDKEvent.ProjectChanged, { old: null, new: "project_1234467898" }, false);
        await Delay(100);
        const mockedEventTracker: EventTracker = EventTracker.mock.instances[0];
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: expect.objectContaining({
            language: "de",
            region: "DE",
            sdk_version: SDK_VERSION,
            custom_attributes: {
              "car.s": "BMW",
              "age.i": 32,
              "michel.a": ["C'est", "le", "bresil"],
            },
          }),
        });
        expect(mockedEventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });
      it("Profile Data Changed should be sent with specific configuration", async () => {
        const sdk = new BaseSdk();

        await sdk.setup({
          apiKey: "DEV12345",
          authKey: "1.test",
          migrations: {
            v4: {
              customData: true,
            },
          },
        });
        LocalEventBus.emit(LocalSDKEvent.ProjectChanged, { old: null, new: "project_1234467898" }, false);
        await Delay(100);
        const mockedEventTracker: EventTracker = EventTracker.mock.instances[0];
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: expect.objectContaining({
            language: "de",
            region: "DE",
            custom_attributes: {
              "car.s": "BMW",
              "age.i": 32,
              "michel.a": ["C'est", "le", "bresil"],
            },
          }),
        });
        expect(mockedEventTracker.track).toHaveBeenCalledWith(expectedTrackedEvent);
      });
      it("Profile Data Changed should NOT be sent with specific configuration", async () => {
        const sdk = new BaseSdk();
        await sdk.setup({
          apiKey: "DEV12345",
          authKey: "1.test",
          migrations: {
            v4: {
              customData: false,
            },
          },
        });
        LocalEventBus.emit(LocalSDKEvent.ProjectChanged, { old: null, new: "project_1234467898" }, false);
        await Delay(100);
        const mockedEventTracker: EventTracker = EventTracker.mock.instances[0];
        const expectedTrackedEvent = expect.objectContaining({
          name: InternalSDKEvent.ProfileDataChanged,
          params: expect.objectContaining({
            language: "de",
            region: "DE",
            custom_attributes: {
              "car.s": "BMW",
              "age.i": 32,
              "michel.a": ["C'est", "le", "bresil"],
            },
          }),
        });
        expect(mockedEventTracker.track).not.toHaveBeenCalledWith(expectedTrackedEvent);
      });
    });
  });

  describe("Event order", () => {
    it("Test events are tracked in right orders", async () => {
      // Take out of from probation to avoid parasites events
      const parameterStore = await ParameterStore.getInstance();
      await parameterStore.setParameterValue(ProfileKeys.ProfileProbation, true);

      // Init profile module
      const { profileModule, eventTracker } = await initProfileModule();
      const profile = await profileModule.get();

      // Clear mock
      eventTracker.events = [];

      await profile.identify({ customId: "test_custom_identifier" });
      await profile.edit(editor => editor.setEmailAddress("test@batch.com"));
      eventTracker?.track(new PublicEvent("TEST_EVENT_1", false));
      await profile.identify(null);

      const expectedIdentifyEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileIdentify,
        params: {
          identifiers: {
            custom_id: "test_custom_identifier",
            install_id: "test_installation_id",
          },
        },
      });
      const expectedEditEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileDataChanged,
        params: { email: "test@batch.com" },
      });
      const expectedIdentifyNullEvent = expect.objectContaining({
        name: InternalSDKEvent.ProfileIdentify,
        params: {
          identifiers: {
            install_id: "test_installation_id",
          },
        },
      });

      expect(eventTracker.track).toHaveBeenCalledWith(expectedIdentifyEvent);
      expect(eventTracker.track).toHaveBeenCalledWith(expectedEditEvent);
      expect(eventTracker.track).toHaveBeenCalledWith(expectedIdentifyNullEvent);
      expect(eventTracker.events[0].name).toEqual(InternalSDKEvent.ProfileIdentify);
      expect(eventTracker.events[1].name).toEqual(InternalSDKEvent.InstallNativeDataChanged);
      expect(eventTracker.events[2].name).toEqual(InternalSDKEvent.ProfileDataChanged);
      expect(eventTracker.events[3].name).toEqual("E.TEST_EVENT_1");
      expect(eventTracker.events[4].name).toEqual(InternalSDKEvent.ProfileIdentify);
      expect(eventTracker.events[5].name).toEqual(InternalSDKEvent.InstallNativeDataChanged);
    });
  });
});
