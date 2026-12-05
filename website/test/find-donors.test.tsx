import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FindDonorsPage from "../app/find-donors/page";

vi.mock("@/lib/api", () => ({
  ApiError: class ApiError extends Error {},
  BLOOD_GROUPS: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
  INDIA_STATES: ["Delhi", "Maharashtra"],
  getApproximateLocation: vi.fn(),
  apiRequest: vi.fn(),
}));

describe("FindDonorsPage", () => {
  it("renders required donor search fields", () => {
    render(<FindDonorsPage />);
    expect(screen.getByLabelText("Blood group needed")).toBeInTheDocument();
    expect(screen.getByLabelText("State or union territory (India)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search available donors" })).toBeInTheDocument();
  });
});
