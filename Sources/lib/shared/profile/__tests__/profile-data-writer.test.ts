import { Consts } from "com.batch.shared/constants/user";
import { ProfileAttributeType } from "com.batch.shared/profile/profile-data-types";
import ProfileDataWriter from "com.batch.shared/profile/profile-data-writer";
import { IProfileOperation, ProfileDataOperation } from "com.batch.shared/profile/profile-operations";

jest.mock("com.batch.shared/persistence/profile");
jest.mock("com.batch.shared/persistence/user-data");

describe("User data", () => {
  it("when params are empty", async () => {
    const operations: IProfileOperation[] = [];

    const userDataWriter = new ProfileDataWriter(false);
    const userData = userDataWriter.applyCustomOperations(operations);

    await expect(userData).resolves.toEqual({});
  });

  it("when params are empty and source has attribute", async () => {
    const operations: IProfileOperation[] = [];

    const userDataWriter = new ProfileDataWriter(true, {
      foo: {
        type: ProfileAttributeType.STRING,
        value: "bar",
      },
      int: {
        type: ProfileAttributeType.INTEGER,
        value: 22,
      },
      interests: {
        type: ProfileAttributeType.ARRAY,
        value: new Set(["foo", "bar"]),
      },
    });
    const userData = userDataWriter.applyCustomOperations(operations);

    await expect(userData).resolves.toEqual({
      foo: {
        type: ProfileAttributeType.STRING,
        value: "bar",
      },
      int: {
        type: ProfileAttributeType.INTEGER,
        value: 22,
      },
      interests: {
        type: ProfileAttributeType.ARRAY,
        value: new Set(["foo", "bar"]),
      },
    });
  });

  it("properly merges attributes", async () => {
    const userDataWriter = new ProfileDataWriter(true, {
      foo: {
        type: ProfileAttributeType.STRING,
        value: "bar",
      },
      int: {
        type: ProfileAttributeType.INTEGER,
        value: 22,
      },
      interests: {
        type: ProfileAttributeType.ARRAY,
        value: new Set(["foo", "bar"]),
      },
    });

    const operations: IProfileOperation[] = [
      {
        operation: ProfileDataOperation.SetAttribute,
        value: "hello",
        key: "hi",
        type: ProfileAttributeType.STRING,
      },
      {
        operation: ProfileDataOperation.RemoveAttribute,
        key: "foo",
      },
      {
        operation: ProfileDataOperation.RemoveFromArray,
        key: "interests",
        value: ["foo"],
      },
    ];

    const userData = userDataWriter.applyCustomOperations(operations);

    await expect(userData).resolves.toEqual({
      foo: { type: ProfileAttributeType.UNKNOWN, value: null },
      hi: {
        type: ProfileAttributeType.STRING,
        value: "hello",
      },
      int: {
        type: ProfileAttributeType.INTEGER,
        value: 22,
      },
      interests: {
        type: ProfileAttributeType.ARRAY,
        value: new Set(["bar"]),
      },
    });
  });
});

describe("User data: Attributes", () => {
  it("should return the transaction when it's ok", async () => {
    const operations: IProfileOperation[] = [
      {
        operation: ProfileDataOperation.SetAttribute,
        value: "amhe",
        key: "hobbies",
        type: ProfileAttributeType.STRING,
      },
      {
        operation: ProfileDataOperation.SetAttribute,
        value: "sports",
        key: "hobbies",
        type: ProfileAttributeType.STRING,
      },
      {
        operation: ProfileDataOperation.SetAttribute,
        value: 23,
        key: "age",
        type: ProfileAttributeType.INTEGER,
      },
      {
        operation: ProfileDataOperation.RemoveAttribute,
        key: "hobbies",
      },
      {
        operation: ProfileDataOperation.SetAttribute,
        value: "fruits",
        key: "interests",
        type: ProfileAttributeType.STRING,
      },
      {
        operation: ProfileDataOperation.AddToArray,
        key: "os",
        value: ["linux"],
      },
      {
        operation: ProfileDataOperation.AddToArray,
        key: "os",
        value: ["linux"],
      },
      {
        operation: ProfileDataOperation.RemoveFromArray,
        key: "os",
        value: ["linux"],
      },
      {
        operation: ProfileDataOperation.AddToArray,
        key: "games",
        value: ["aoe2"],
      },
    ];

    const userDataWriter = new ProfileDataWriter(true);
    const userData = userDataWriter.applyCustomOperations(operations);

    await expect(userData).resolves.toEqual({
      age: {
        type: "i",
        value: 23,
      },
      hobbies: {
        type: "",
        value: null,
      },
      interests: {
        type: "s",
        value: "fruits",
      },
      os: { value: null, type: "" },
      games: { value: new Set(["aoe2"]), type: "a" },
    });
  });

  it("should return throw error when volume limits are exceeded", async () => {
    const operations: IProfileOperation[] = [];

    for (let i = 0; i < 51; i++) {
      operations.push({
        operation: ProfileDataOperation.SetAttribute,
        value: i,
        key: `key${i}`,
        type: ProfileAttributeType.INTEGER,
      });
    }

    const userDataWriter = new ProfileDataWriter(true);
    await expect(() => userDataWriter.applyCustomOperations(operations)).rejects.toThrow(
      new Error(`Custom data cannot hold more than ${Consts.MaxProfileAttributesCount} attributes. Rolling back transaction.`)
    );
  });

  it("should return throw error when array attributes count limits are exceeded", async () => {
    const operations: IProfileOperation[] = [];

    for (let i = 0; i < 16; i++) {
      operations.push({
        operation: ProfileDataOperation.SetAttribute,
        value: new Set([`value${i}`]),
        key: `key${i}`,
        type: ProfileAttributeType.ARRAY,
      });
    }

    const userDataWriter = new ProfileDataWriter(true);
    await expect(() => userDataWriter.applyCustomOperations(operations)).rejects.toThrow(
      new Error(`Custom data cannot hold more than ${Consts.MaxProfileArrayAttributesCount} array attributes. Rolling back transaction.`)
    );
  });

  it("should return throw error when volume limits are exceeded on CEP", async () => {
    const operations: IProfileOperation[] = [];
    const values = [];
    for (let i = 0; i < 26; i++) {
      values.push(`AMHE${i}`);
    }
    operations.push({
      operation: ProfileDataOperation.AddToArray,
      key: "hobbies",
      value: values,
    });
    const userDataWriter = new ProfileDataWriter(false);
    await expect(() => userDataWriter.applyCustomOperations(operations)).rejects.toThrow(
      new Error(`An ARRAY attribute cannot hold more than ${Consts.MaxProfileArrayItems} items on CEP. Rolling back transaction.`)
    );
  });

  it("should return throw error when volume limits are exceeded on MEP", async () => {
    const operations: IProfileOperation[] = [];
    const values = [];
    for (let i = 0; i < 51; i++) {
      values.push(`AMHE${i}`);
    }
    operations.push({
      operation: ProfileDataOperation.AddToArray,
      key: "hobbies",
      value: values,
    });
    const userDataWriter = new ProfileDataWriter(true);
    await expect(() => userDataWriter.applyCustomOperations(operations)).rejects.toThrow(
      new Error(`An ARRAY attribute cannot hold more than ${Consts.MaxProfileArrayItemsCompat} items on MEP. Rolling back transaction.`)
    );
  });
});

describe("User data: array value case", () => {
  const operations: IProfileOperation[] = [
    { operation: ProfileDataOperation.SetAttribute, key: "Sports", type: ProfileAttributeType.ARRAY, value: new Set(["Foot", "Golf"]) },
    { operation: ProfileDataOperation.RemoveFromArray, key: "sports", value: ["foot"] },
    { operation: ProfileDataOperation.AddToArray, key: "tags", value: ["Foo"] },
    { operation: ProfileDataOperation.RemoveFromArray, key: "tags", value: ["Bar"] },
  ];

  it("keeps the case of array values in the profile data model", async () => {
    const userDataWriter = new ProfileDataWriter(false);
    expect(await userDataWriter.applyCustomOperations(operations)).toEqual({
      sports: { type: ProfileAttributeType.ARRAY, value: new Set(["Foot", "Golf"]) },
      tags: { type: ProfileAttributeType.ARRAY, value: { $add: new Set(["Foo"]), $remove: new Set(["Bar"]) } },
    });
  });

  it("lowercases array values in the install data model (MEP), as the native SDKs do for tags", async () => {
    const userDataWriter = new ProfileDataWriter(true);
    expect(await userDataWriter.applyCustomOperations(operations)).toEqual({
      sports: { type: ProfileAttributeType.ARRAY, value: new Set(["golf"]) },
      tags: { type: ProfileAttributeType.ARRAY, value: new Set(["foo"]) },
    });
  });

  it("validates MEP array values after lowercasing them, since lowercasing can lengthen a value", async () => {
    // 64 characters, the MEP limit, that become 128 once lowercased.
    const value = "\u0130".repeat(Consts.AttributeStringMaxLengthMEP);
    const userDataWriter = new ProfileDataWriter(true);
    expect(
      await userDataWriter.applyCustomOperations([
        { operation: ProfileDataOperation.SetAttribute, key: "tags", type: ProfileAttributeType.ARRAY, value: new Set([value]) },
        { operation: ProfileDataOperation.AddToArray, key: "added", value: [value] },
      ])
    ).toEqual({});
  });
});
