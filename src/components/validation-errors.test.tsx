import { render, screen } from "@testing-library/react";
import { ValidationErrors } from "@/components/validation-errors";
import { AmountValidationError } from "@/lib/receipt-utils";
import { formatCurrency } from "@/lib/currency";

describe("ValidationErrors", () => {
  it("formats each error with its own currency in a mixed session", () => {
    render(
      <ValidationErrors
        currencyCode="USD"
        errors={[
          {
            type: AmountValidationError.NEGATIVE_AMOUNT,
            message: "EUR receipt subtotal cannot be negative",
            actual: -40,
            currency: "EUR",
          },
        ]}
      />
    );

    expect(screen.getByText((_, node) => {
      return node?.textContent === `Current value: ${formatCurrency(-40, "EUR")}`;
    })).toBeInTheDocument();
    expect(screen.queryByText((_, node) => {
      return node?.textContent === `Current value: ${formatCurrency(-40, "USD")}`;
    })).not.toBeInTheDocument();
  });
});
