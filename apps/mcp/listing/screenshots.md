# Claude carousel screenshots

Claude's directory wants 3 to 5 PNGs, at least 1000 px wide, cropped to the app response without the prompt, with each prompt pasted separately in the portal. No video or GIF, and one set covers desktop and mobile. A template is in Anthropic's [MCP Apps Figma community file](https://www.figma.com/community/file/1597641111449594397/mcp-apps-for-claude).

## How to capture

- Use claude.ai in a desktop browser, with the Tupa connector added as a custom connector and turned on for the chat.
- Make the window wide enough that the response column is over 1000 px at 1×, or capture at 2× (a Retina display gives 2× by default). Every file must be at least 1000 px wide after cropping.
- Light theme, English, one new chat per shot, so no earlier context shows.
- Send the prompt exactly as written, wait for the card to finish, then crop from the top of Claude's response to the bottom of the card. Leave the prompt bubble and the input box out.
- If Claude asks a question first, answer it and capture the response that has the card. If it describes the plan in more than a short paragraph before calling the tool, crop to the last lines above the card plus the card.
- Don't tap Open in Tupa before capturing, so the card shows its resting state.
- Save as `claude-1.png` to `claude-5.png` beside this file. PNGs here are not committed until the owner decides to keep them.

## The five shots

### 1. A new trip

Prompt:

```
Plan four days in San Diego in February with the kids. We want whale watching and maybe the zoo. Add it to Tupa.
```

View: Claude's short summary of the plan, then the card: "Trip ready to import", the trip title, the date range, chips for days, items and ideas (whale watching should land as an idea, the zoo as a maybe plan), and the Open in Tupa button. If Claude asks for dates, answer "February 12 to 15, 2027".

### 2. A booking added to an existing trip

Prompt:

```
Here's the confirmation for our hotel in Kyoto: Hotel Kanra Kyoto, check-in March 1, 2027, check-out March 4, confirmation K7Q2XZ, Deluxe Twin. Add it to my Japan trip in Tupa.
```

View: the card reads "1 item ready to add", with the title "Japan" and the check-in date (the card shows the dates the items start on), and the Open in Tupa button. Claude's line above it should mention that Tupa merges it into the Japan trip.

### 3. Expenses from a receipt

Prompt:

```
Add this receipt to my San Diego trip in Tupa. I paid, and we split it evenly with Riley.
```

Attach a photo of a real restaurant receipt with no card number or personal details visible (a sample receipt made for the shot is fine). Paste the prompt text in the portal without the attachment.

View: the card reads "1 expense ready to add", with "San Diego", the date and a chip with the total in its currency, and the Open in Tupa button. Crop out the receipt photo, which belongs to the prompt.

### 4. A trip with no dates yet

Prompt:

```
We have a week in Portugal in May but no plan yet. Put Lisbon, Sintra and a day trip to Porto into Tupa as ideas.
```

View: the card reads "Trip ready to import" with the title, "Dates not set yet" and a chip for 3 ideas, and the Open in Tupa button. If Claude picks dates in May on its own, that's fine too; the shot then shows the dates instead.

### 5. A full itinerary from the chat

Prompt:

```
Plan a week in Japan from March 1 to 7, 2027: three nights in Kyoto, then Tokyo, with the shinkansen between them, a sushi dinner reservation in Tokyo, and teamLab Planets. Add the whole plan to Tupa.
```

View: the card for a longer trip: "Trip ready to import", "Japan" (or Claude's title), the date range and chips for 7 days and the item count. This shot shows that a whole multi-day plan goes over in one link.

## Prompts to paste in the portal

1. Plan four days in San Diego in February with the kids. We want whale watching and maybe the zoo. Add it to Tupa.
2. Here's the confirmation for our hotel in Kyoto: Hotel Kanra Kyoto, check-in March 1, 2027, check-out March 4, confirmation K7Q2XZ, Deluxe Twin. Add it to my Japan trip in Tupa.
3. Add this receipt to my San Diego trip in Tupa. I paid, and we split it evenly with Riley.
4. We have a week in Portugal in May but no plan yet. Put Lisbon, Sintra and a day trip to Porto into Tupa as ideas.
5. Plan a week in Japan from March 1 to 7, 2027: three nights in Kyoto, then Tokyo, with the shinkansen between them, a sushi dinner reservation in Tokyo, and teamLab Planets. Add the whole plan to Tupa.
