import "./styles.css";
export const metadata = {
  title: "ComplAI · Campus workspace",
  description: "Report campus issues and follow their resolution.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
