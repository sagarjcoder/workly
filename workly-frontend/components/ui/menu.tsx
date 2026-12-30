"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";

type OpenMenu = (anchor: HTMLElement, content: ReactNode) => void;
const MenuContext = createContext<OpenMenu>(() => {});

/** Opens a menu below any element, or closes it when the content is null. One shared menu keeps lists with hundreds of buttons fast. */
export const useMenu = () => useContext(MenuContext);

export function MenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<{ id: number; anchor: HTMLElement; rect: DOMRect; content: ReactNode } | null>(null);
  const open = useCallback<OpenMenu>((anchor, content) => {
    setMenu((old) => content === null ? null : ({ id: (old?.id ?? 0) + 1, anchor, rect: anchor.getBoundingClientRect(), content }));
  }, []);

  return (
    <MenuContext.Provider value={open}>
      {children}
      {menu && (
        <DropdownMenu.Root key={menu.id} open onOpenChange={(isOpen) => !isOpen && setMenu(null)}>
          <DropdownMenu.Trigger asChild>
            <span
              style={{
                position: "fixed",
                pointerEvents: "none",
                left: menu.rect.left,
                top: menu.rect.top,
                width: menu.rect.width,
                height: menu.rect.height,
              }}
            />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="menu"
              align="start"
              sideOffset={4}
              collisionPadding={8}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                // A menu item can open a dialog or move focus itself. Leave that alone.
                if (document.activeElement === document.body) menu.anchor.focus({ preventScroll: true });
              }}
            >
              {menu.content}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </MenuContext.Provider>
  );
}

interface MenuItemProps {
  icon?: ReactNode;
  /** Set for choices. Leave empty for actions. */
  checked?: boolean;
  danger?: boolean;
  /** Keeps the menu open, for lists where several items can be on. */
  keepOpen?: boolean;
  onSelect: () => void;
  children: ReactNode;
}

export function MenuItem({ icon, checked, danger, keepOpen, onSelect, children }: MenuItemProps) {
  const props = {
    className: "menu-item",
    "data-danger": danger,
    onSelect: (event: Event) => {
      if (keepOpen) event.preventDefault();
      onSelect();
    },
  };
  const body = (
    <>
      {icon}
      <span className="flex-1 truncate">{children}</span>
      {checked && <Check size={16} aria-hidden />}
    </>
  );
  return checked === undefined ? (
    <DropdownMenu.Item {...props}>{body}</DropdownMenu.Item>
  ) : (
    <DropdownMenu.CheckboxItem {...props} checked={checked}>
      {body}
    </DropdownMenu.CheckboxItem>
  );
}

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <DropdownMenu.Label className="menu-label">{children}</DropdownMenu.Label>
);

export const MenuSeparator = () => <DropdownMenu.Separator className="menu-separator" />;
