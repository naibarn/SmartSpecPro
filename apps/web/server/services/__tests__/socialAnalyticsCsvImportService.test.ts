import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb, mockGetDb, mockTx, mockInsertQuery } = vi.hoisted(() => {
  const mockInsertQuery = {
    values: vi.fn(),
    onConflictDoNothing: vi.fn(),
    returning: vi.fn(),
  };
  const mockTx = { insert: vi.fn() };
  const mockDb = {
    select: vi.fn(),
    transaction: vi.fn(),
  };
  const mockGetDb = vi.fn();
  return { mockDb, mockGetDb, mockTx, mockInsertQuery };
});

vi.mock("../../db", () => ({ getDb: mockGetDb }));

import { importSocialAnalyticsCsv } from "../socialAnalyticsService";

function selectChain(rows: unknown[]) {
  const chain = {
    from: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    limit: vi.fn(),
  };
  chain.from.mockReturnValue(chain);
  chain.innerJoin.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  chain.limit.mockResolvedValue(rows);
  return chain;
}

const csvText = [
  '"ID โพสต์","ID เพจ",ชื่อเพจ,ชื่อ,"เวลาที่เผยแพร่",ลิงก์ถาวร,ประเภทโพสต์,ยอดดู',
  'post-1,export-page,เรื่องดีมาเล่า,ตัวอย่างโพสต์,"12/13/2026 06:25",https://www.facebook.com/reel/2342374040016917/,"คลิป Reels",42',
].join("\n");

describe("importSocialAnalyticsCsv", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetDb.mockResolvedValue(mockDb);
    mockDb.select
      .mockReturnValueOnce(
        selectChain([
          {
            id: 10,
            providerPageId: "selected-page-id",
            pageName: "เรื่องดีมาเล่า",
          },
        ])
      )
      .mockReturnValueOnce(selectChain([]))
      .mockReturnValueOnce(selectChain([]));
    mockInsertQuery.values.mockReturnValue(mockInsertQuery);
    mockInsertQuery.onConflictDoNothing.mockReturnValue(mockInsertQuery);
    mockInsertQuery.returning.mockResolvedValue([{ id: 99 }]);
    mockTx.insert.mockReturnValue(mockInsertQuery);
    mockDb.transaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      callback(mockTx)
    );
  });

  it("imports matched rows with the selected provider Page ID in provenance", async () => {
    const result = await importSocialAnalyticsCsv({
      tenantId: "tenant-1",
      userId: 7,
      pageId: 10,
      csvText,
      originalTimezone: "Asia/Bangkok",
      sourceFileName: "meta-export.csv",
    });

    expect(result).toMatchObject({
      matchedRows: 1,
      importedRows: 1,
      alreadyImportedRows: 0,
    });
    const insertedValues = mockInsertQuery.values.mock.calls[0]?.[0];
    expect(insertedValues.sourceDefinition).toMatchObject({
      csvPageId: "export-page",
      selectedProviderPageId: "selected-page-id",
      identityOrigin: "csv_page_export",
    });
    expect(mockDb.transaction).toHaveBeenCalledTimes(1);
  });
});
