import { ArrowUpRight, Trash2 } from 'lucide-react';
import type { SavedQrItem } from '../types';

interface RecentViewProps {
  items: SavedQrItem[];
  onLoad: (item: SavedQrItem) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onGoToGenerator: () => void;
}

export function RecentView({
  items,
  onLoad,
  onDelete,
  onClearAll,
  onGoToGenerator,
}: RecentViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
            Saved QR Codes
          </h1>
          <p className="mt-1.5 text-sm text-neutral-600">
            Stored locally in your browser so you can reopen or re-export past codes anytime.
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-md border border-neutral-200 bg-white px-3.5 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear all</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg border border-neutral-200 bg-white px-6 py-16 text-center">
          <p className="text-sm font-medium text-neutral-900">No saved codes yet</p>
          <p className="mt-1.5 text-sm text-neutral-500">
            Click Save in the generator or download a QR code to keep it here.
          </p>
          <button
            type="button"
            onClick={onGoToGenerator}
            className="mt-5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer"
          >
            Open generator
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
          <ul className="divide-y divide-neutral-200">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-neutral-50/70 transition-colors"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border border-neutral-200 bg-white p-1">
                    <img
                      src={`data:image/png;base64,${item.pngBase64}`}
                      alt={`QR code for ${item.label}`}
                      className="h-full w-full object-contain"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-neutral-900">
                      {item.label}
                    </p>
                    <p className="mt-1 truncate font-mono text-xs text-neutral-500">
                      {item.data}
                    </p>
                    <p className="mt-1 text-xs text-neutral-500 tabular-nums">
                      Version {item.version} ({item.size}×{item.size})
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Level {item.ec}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {new Date(item.savedAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLoad(item)}
                    className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Load</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    aria-label={`Delete ${item.label}`}
                    className="inline-flex items-center justify-center rounded-md border border-neutral-200 bg-white p-1.5 text-neutral-500 hover:text-red-700 hover:border-red-200 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
