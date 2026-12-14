import { fireEvent, screen } from '@testing-library/react'

export function openOwlActions(button = screen.getByTestId('eule-more')) {
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button)
}
