import './globals.css';
export const metadata = { title: 'Dealer Desk', description: 'Dealer and supplier business management' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
