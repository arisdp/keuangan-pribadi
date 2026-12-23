import React, { useEffect, useRef } from 'react';
import { formatCurrency, parseCurrencyInput } from '../../utils/formatters';

export interface FormattedNumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string | number | null | undefined;
  onChange: (value: string, numValue: number) => void;
  prefix?: string;
  allowNegative?: boolean;
}

export { formatCurrency };

export const FormattedNumberInput: React.FC<FormattedNumberInputProps> = ({
  value,
  onChange,
  prefix: _prefix,
  className = '',
  placeholder = '0',
  allowNegative = false,
  disabled,
  required,
  id,
  name,
  onBlur,
  onFocus,
  autoFocus,
  readOnly,
  ...rest
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const displayValue = formatCurrency(value);

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
    }
  }, [autoFocus]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { rawString, numberValue } = parseCurrencyInput(e.target.value, allowNegative);
    onChange(rawString, numberValue);
  };

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="numeric"
      value={displayValue}
      onChange={handleChange}
      placeholder={placeholder}
      className={className}
      disabled={disabled}
      required={required}
      id={id}
      name={name}
      onBlur={onBlur}
      onFocus={onFocus}
      readOnly={readOnly}
      {...rest}
    />
  );
};

export default FormattedNumberInput;
