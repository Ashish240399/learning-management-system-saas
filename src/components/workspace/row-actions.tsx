"use client";

import { MoreVertical, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ConfirmAction } from "@/components/shared/confirm-button";

export function RowActions({ onEdit, onDelete, deleteLabel = "this item", extra }: {
  onEdit?: () => void;
  onDelete?: () => void | Promise<void>;
  deleteLabel?: string;
  extra?: { label: string; icon?: React.ComponentType<{ className?: string }>; onClick: () => void }[];
}) {
  return (
    <div className="flex items-center justify-end gap-1">
      {onDelete && (
        <ConfirmAction title={`Delete ${deleteLabel}?`} onConfirm={onDelete}>
          <Button variant="ghost" size="icon-sm" aria-label="Delete" className="text-muted-foreground hover:text-destructive">
            <Trash2 />
          </Button>
        </ConfirmAction>
      )}
      {(onEdit || extra?.length) && (
        // Non-modal: items often open dialogs or remove the row itself.
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More actions">
              <MoreVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onEdit && (
              <DropdownMenuItem onClick={onEdit}>
                <Pencil /> Edit
              </DropdownMenuItem>
            )}
            {extra?.map((e) => (
              <DropdownMenuItem key={e.label} onClick={e.onClick}>
                {e.icon && <e.icon />} {e.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
