import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { uiStore } from "../store/index.ts";
import { App } from "./App.tsx";

describe("App foundation shell", () => {
  beforeEach(() => {
    uiStore.getState().setTheme("dark");
  });

  it("renders semantic landmarks and issue key preview", () => {
    render(<App />);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: /trackline/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("TRK-001")).toBeInTheDocument();
  });

  it("toggles document data-theme between dark and light and initializes from light", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    const toggleToLight = screen.getByRole("button", {
      name: /switch to light theme/i,
    });
    await user.click(toggleToLight);

    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    const toggleToDark = screen.getByRole("button", {
      name: /switch to dark theme/i,
    });
    await user.click(toggleToDark);
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");

    unmount();
    document.documentElement.setAttribute("data-theme", "light");
    render(<App />);
    expect(
      screen.getByRole("button", { name: /switch to dark theme/i }),
    ).toBeInTheDocument();
  });
});
