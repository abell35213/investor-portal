import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SYSTEM_LABEL, systemWarranty, type PropertySystem } from "@/lib/renovation/display";
import type { PropertySystemRow } from "@/lib/server/renovation";

/** The home's systems and their warranties. The warranty link shows only for documents the reader may open. */
export function SystemsTable({ systems, now = new Date() }: { systems: PropertySystemRow[]; now?: Date }) {
  return (
    <Card aria-labelledby="systems-title">
      <CardHeader>
        <CardTitle id="systems-title">Systems and warranties</CardTitle>
        <CardDescription>
          {systems.length === 0 ? "The roof, heating and cooling, water heater and other systems are listed here once recorded." : "Install year and warranty of the home's major systems."}
        </CardDescription>
      </CardHeader>
      {systems.length > 0 && (
        <Table scrollLabel="Systems and warranties table">
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="whitespace-normal">System</TableHead>
                <TableHead scope="col" className="whitespace-normal">Installed</TableHead>
                <TableHead scope="col" className="whitespace-normal">Make and model</TableHead>
                <TableHead scope="col" className="whitespace-normal">Warranty</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {systems.map((s) => {
                const warranty = systemWarranty(s.warranty_expires_at, now);
                const label = SYSTEM_LABEL[s.system as PropertySystem];
                return (
                  <TableRow key={s.id}>
                    <TableHead scope="row" className="font-medium whitespace-normal">
                      {label}
                    </TableHead>
                    <TableCell>{s.install_year ?? "Not recorded"}</TableCell>
                    <TableCell>{s.make_model || "Not recorded"}</TableCell>
                    <TableCell>
                      <span className={warranty.kind === "expired" ? "text-muted-foreground" : undefined}>
                        {warranty.kind === "none" ? "None recorded" : warranty.label}
                      </span>
                      {s.warranty_doc_id && (
                        <>
                          {" · "}
                          <a href={`/api/documents/${s.warranty_doc_id}/download`} className="underline underline-offset-4">
                            Warranty document<span className="sr-only"> for the {label.toLowerCase()}</span>
                          </a>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
      )}
    </Card>
  );
}
