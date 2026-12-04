import { useRef } from 'react'
import { Platform, Text } from 'react-native'
import { Button } from '@steuereule/ui'
import { RECEIPT_ACCEPT, type ReceiptPickerButtonProps } from './receiptPicker.types'

export { RECEIPT_ACCEPT, BUSINESS_RECEIPT_ACCEPT, type ReceiptPickerButtonProps } from './receiptPicker.types'

/**
 * One file picker for PDFs and photos, shared by the LStB mask, the Belege inbox and the chat. The web build uses
 * a hidden file input; the native app has its own (`ReceiptPickerButton.native.tsx`: camera, photos, files).
 */
export function ReceiptPickerButton({
  onFile,
  multiple,
  disabled,
  testID,
  children,
  variant,
  unsupportedHint,
  hintStyle,
  inputTestID,
  accept = RECEIPT_ACCEPT,
}: ReceiptPickerButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)

  if (Platform.OS !== 'web') {
    return unsupportedHint ? (
      <Text style={hintStyle} testID={`${testID}-unsupported`}>
        {unsupportedHint}
      </Text>
    ) : null
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple === true}
        data-testid={inputTestID ?? `${testID}-input`}
        style={{ display: 'none' }}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          for (const file of multiple === true ? files : files.slice(0, 1)) onFile(file)
        }}
      />
      <Button
        {...(variant ? { variant } : {})}
        onPress={() => inputRef.current?.click()}
        disabled={disabled === true}
        testID={testID}
      >
        {children}
      </Button>
    </>
  )
}
