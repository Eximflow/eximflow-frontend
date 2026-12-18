import "./helpers";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DateTimeInput } from "../date-input";

afterEach(cleanup);
it.each([true,false])("date-only rollover seconds preservation enabled=%s", (enabled) => {
 const onChange = vi.fn();
 const {container}=render(<DateTimeInput preserveSecondsOnDateEdit={enabled} label="ETD" timeZone="Asia/Kolkata" value="2026-12-27T05:04:24.125678Z" onChange={onChange}/>);
 const date=container.querySelector("input")!;
 fireEvent.change(date,{target:{value:"2027-01-03"}});
 fireEvent.blur(date);
 expect(onChange).toHaveBeenLastCalledWith(enabled?"2027-01-03T05:04:24.125678Z":"2027-01-03T05:04:00.000Z");
});
it("an explicit time edit sets the chosen minute",()=>{
 const onChange=vi.fn();
 render(<DateTimeInput preserveSecondsOnDateEdit label="ETD" timeZone="Asia/Kolkata" value="2026-12-27T05:04:24Z" onChange={onChange}/>);
 const time=screen.getByDisplayValue("10:34");
 fireEvent.change(time,{target:{value:"10:40"}});
 fireEvent.blur(time);
 expect(onChange).toHaveBeenLastCalledWith("2026-12-27T05:10:00.000Z");
});
