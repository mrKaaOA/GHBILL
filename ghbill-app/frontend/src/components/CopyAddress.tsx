import { useState } from "react";

interface Props {
  address: string;
  truncate?: boolean; // show 0x1234…5678 instead of full address
}

export default function CopyAddress({ address, truncate = false }: Props) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const display = truncate
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : address;

  return (
    <button
      onClick={copy}
      title={copied ? "Copied!" : "Copy address"}
      className="flex items-center gap-1 font-mono text-xs text-gray-500 hover:text-gray-800 transition-colors group"
    >
      <span>{display}</span>
      <span className="text-gray-300 group-hover:text-gray-500 transition-colors">
        {copied ? (
          // checkmark
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-green-500">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        ) : (
          // copy icon
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
        )}
      </span>
    </button>
  );
}
