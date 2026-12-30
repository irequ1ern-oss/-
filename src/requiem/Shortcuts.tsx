import type { ComponentChildren, JSX, Ref } from 'preact';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/iconData';
import { useLongPress } from '../ui/gestures';
import { Sheet } from './Sheet';

export function HoldButton({
  open,
  hold,
  anchor,
  ...props
}: JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
  open: () => void;
  hold?: () => void;
  anchor?: Ref<HTMLButtonElement>;
}) {
  const gesture = useLongPress({
    onPress: open,
    onLongPress: (target) => {
      if (!hold || target.matches(':disabled') || target.closest('[inert]'))
        return;
      target.dispatchEvent(new Event('nyx:hold', { bubbles: true }));
      target.focus({ preventScroll: true });
      hold();
    },
  });
  return (
    <button
      type="button"
      ref={anchor}
      {...props}
      {...(hold ? gesture : { onClick: open })}
      onKeyDown={(e) => {
        if (
          hold &&
          (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))
        ) {
          e.preventDefault();
          if (!e.repeat) hold();
        }
      }}
    />
  );
}

export type Shortcut = [label: string, icon: IconName, action: () => void];
export function Shortcuts({
  close,
  title,
  detail,
  items,
}: {
  close: () => void;
  title: string;
  detail: ComponentChildren;
  items: Shortcut[];
}) {
  return (
    <Sheet title={title} close={close}>
      <div class="ny-quick">
        <p>{detail}</p>
        <div>
          {items.map(([label, icon, action]) => (
            <button
              key={label}
              onClick={() => {
                close();
                action();
              }}
            >
              <Icon name={icon} size={22} />
              <span>{label}</span>
              <Icon name="caret-right" size={16} />
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
