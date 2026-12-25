import { beforeEach, describe, expect, it, vi } from "vitest";

const mockQuery = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { PATCH, DELETE } from "./route";

function patchRequest(body: unknown) {
  return new Request("http://localhost:3000/api/admin/users/42", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("Admin user status management (/api/admin/users/[id])", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("rejects removed Pending status with 400", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 42, full_name: "Test User", email: "test@example.com", is_active: true, account_status: "ACTIVE", status_reason: null }],
      rowCount: 1,
    });

    const res = await PATCH(patchRequest({ status: "Pending" }), { params: { id: "42" } });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/Only Active, Suspended, or Blocked/i);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("requires a reason for Suspend and Block actions", async () => {
    mockQuery.mockResolvedValue({
      rows: [{ id: 42, full_name: "Test User", email: "test@example.com", is_active: true, account_status: "ACTIVE", status_reason: null }],
      rowCount: 1,
    });

    const suspendRes = await PATCH(patchRequest({ status: "Suspended", reason: "  " }), { params: { id: "42" } });
    expect(suspendRes.status).toBe(400);
    expect((await suspendRes.json()).message).toMatch(/reason is required/i);

    const blockRes = await PATCH(patchRequest({ status: "Blocked" }), { params: { id: "42" } });
    expect(blockRes.status).toBe(400);
    expect((await blockRes.json()).message).toMatch(/reason is required/i);
  });

  it("suspends a user, increments token_version, and logs Admin Activity", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 42, full_name: "Test User", email: "test@example.com", is_active: true, account_status: "ACTIVE", status_reason: null }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // UPDATE users
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // INSERT admin_activity_logs

    const res = await PATCH(
      patchRequest({ status: "Suspended", reason: "Policy review", adminEmail: "admin@example.test" }),
      { params: { id: "42" } }
    );
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[1][0]).toContain("token_version = token_version + 1");
    expect(mockQuery.mock.calls[1][1]).toEqual([false, "SUSPENDED", "Policy review", 42]);
    expect(mockQuery.mock.calls[2][0]).toContain("admin_activity_logs");
    expect(mockQuery.mock.calls[2][1]).toContain("USER_SUSPENDED");
    expect(mockQuery.mock.calls[2][1]).toContain("Policy review");
  });

  it("blocks a user with reason and logs USER_BLOCKED", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 42, full_name: "Test User", email: "test@example.com", is_active: true, account_status: "ACTIVE", status_reason: null }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await PATCH(
      patchRequest({ status: "Blocked", reason: "Repeated abuse", adminEmail: "admin@example.test" }),
      { params: { id: "42" } }
    );
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[1][1]).toEqual([false, "BLOCKED", "Repeated abuse", 42]);
    expect(mockQuery.mock.calls[2][1]).toContain("USER_BLOCKED");
  });

  it("unblocks a blocked user back to Active and clears reason", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 42, full_name: "Test User", email: "test@example.com", is_active: false, account_status: "BLOCKED", status_reason: "Repeated abuse" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const res = await PATCH(
      patchRequest({ status: "Active", reason: "Issue resolved", adminEmail: "admin@example.test" }),
      { params: { id: "42" } }
    );
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[1][1]).toEqual([true, "ACTIVE", null, 42]);
    expect(mockQuery.mock.calls[2][1]).toContain("USER_UNBLOCKED");
  });

  it("deletes user as a separate action and logs USER_DELETED", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 42, full_name: "Test User", email: "test@example.com", is_active: true, account_status: "ACTIVE" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // DELETE users
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // INSERT admin_activity_logs

    const res = await DELETE(
      new Request("http://localhost:3000/api/admin/users/42?adminEmail=admin@example.test", {
        method: "DELETE",
      }),
      { params: { id: "42" } }
    );
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[1][0]).toContain("DELETE FROM users");
    expect(mockQuery.mock.calls[2][1]).toContain("USER_DELETED");
  });
});
