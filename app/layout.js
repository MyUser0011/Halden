import "./globals.css";
export const metadata = { title: "Halden-X2 Rev C Workbench", description: "Synthetic training simulation: hardware design workbench" };
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <b>Halden-X2 Rev C Workbench</b>
          <nav>
            <a href="/">Workbench</a>
            <a href="/release-pack">Release pack</a>
            <a href="/report-data">Report data</a>
          </nav>
          <span className="sim">Synthetic training data. Not a live product.</span>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
