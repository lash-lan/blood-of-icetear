// Vordain's Bestiary: the campaign. Every spoken word, quest and page lives in this one file.
// ['S','words'] is a line. {ask:[...]} is a choice: {t:label, say:spoken line, do:effects, then:[lines]}. Effects: {S:+5} approval, {f:'flag'}, {xp:n}, {charm:'x'}.
export {CO} from './story_data.js';
export const CHARM={
 iron:['The Bell\'s Clapper','Four hundred years of ringing for the dead. You take 9% less harm. Rangers stand longer.',{arm:1,men:1}],
 feather:['Hive Thread','Stronger than rope, and always a little warm. Climbing and running tire you 24% less.',{sta:2}],
 king:['A Tooth She Left','Syrel has asked you twice to throw it away. You hit 10% harder. Power fills 18% faster.',{dmg:1,pow:1}],
 ring:['A Blue Button','Nessa would not take money for it. You take 18% less harm.',{arm:2}],
 tusk:['One Link of Forty','From the winch that held. You hit 10% harder and tire less.',{dmg:1,sta:1}],
 winter:['Wat\'s Pencil','He does not want it back. Power fills 36% faster, and you take 9% less harm.',{pow:2,arm:1}],
 golian:['Vordain\'s Second-Best Pen','He is still using the best one. You hit 20% harder.',{dmg:2}]};
export const WHO={H:['Hannarial'],S:['Solenyra'],Y:['Syrel'],D:['Shaedra'],V:['Chronicler Vordain'],B:['Nessa, a button-seller'],J:['Tam'],L:['Tam\'s wife'],O:['Nessa\'s mother'],T:['The Tylon'],I:['An Imptizzle'],R:['The youngest sister'],R3:['The eldest sister'],G:['The gate sergeant'],K:['The lighthouse keeper'],N:['']};
export const WHO_V={B:'Nessa',O:'her',v5:'him',v6:'him',v7:'her'};
export const INTRO=[
 ['N','South of every road there is a wall. It was raised so that the rest of the world could forget what it was for.'],
 ['N','The beacon fires on the Great Grey Wall never stop. Somebody has to carry the wood.'],
 ['N','And somebody has to write down what comes out of the dark, so that the next man lives longer than the last one.'],
 ['N','His name is Vordain. He has a book, and he is running out of people to finish it.']];
export const FIGHT={S:['Enough.','Stay down.','Go where you are sent.','I can see you.'],Y:['This will hurt.','Breathe. While you can.','Behind you!','Hold still.'],D:['Oh, he is a big one!','Mine!','Dance with me!','Is that all of you?'],H:['Hold the line!','With me!','Forward!','Keep moving!']};
export const BARKS=[
 ['D','I counted eleven kinds of dead thing in that book. I would like to meet them all.'],
 ['S','The souls here are very quiet. That is not the same as being at peace.'],
 ['Y','If anything bites you, tell me at once. Not after supper. At once.'],
 ['D','Do you think he draws them from the front, or does he ask them to turn around?'],
 ['S','There is something under this ground that has been awake longer than we have been alive.'],
 ['Y','The old man coughs when he thinks nobody is listening. I am always listening.'],
 ['D','I like the wall. It is very honest. It says, no.'],
 ['S','Do not whistle here, Shaedra. Something whistled back.']];

/* ---------------------------------------------------------------- the quest tree
   row and col place a quest in the tree. need lists what must be finished first. */
export const QUEST={
 q1:{n:'Look Up First',b:'gorecrawler',row:0,col:1,need:[],at:[2,62],one:'Gore-Crawlers hang above the south road. Kill the pack.',give:{xp:140},tip:'If you hear clicking, look at the branches. Hit one while it hangs, and it falls badly.'},
 q2:{n:'The Bell of Isdowrath',b:'gorecrawler',row:1,col:0,need:['q1'],at:[12,-9],one:'The crawlers have followed you home. Hold the yard, and use the bell.',give:{xp:160,charm:'iron'},tip:'A loud bell drives them off. Ring it when they crowd you, then hunt the ones that run.'},
 q3:{n:'Very Polite',b:'splittongue',row:1,col:1,need:['q1'],at:[74,90],one:'Something in the web wood is killing sentries from far away. Find it.',give:{xp:180},tip:'It clears its throat before it strikes. Put a stone between you, then run at it while the tongues are out.'},
 q4:{n:'The Hive Lord',b:'gorecrawler',row:2,col:1,need:['q3'],at:[112,104],one:'Burn the brood sacs in the nest, and kill the thing that laid them.',give:{xp:260,charm:'feather'},tip:'It keeps calling more until every sac is burned.'},
 q5:{n:'The Open Graves',b:'ghoulmother',row:3,col:1,need:['q4'],at:[-72,112],one:'The dead are missing from the grave field. Find the mother.',give:{xp:320,charm:'king'},tip:'Her long arms reach further than you think. When she screams, step away from the graves.'},
 q6:{n:'If You Hear Its Heart, Run',b:'barlgorrath',row:4,col:1,need:['q5'],at:[0,20],one:'It has no known weakness. Get back behind the Wall.',give:{xp:400},tip:'Do not fight. Do not stop. Watch the ground for its hand.'},
 m1:{n:'Mend the Quarrel',b:'imptizzle',row:0,col:0,need:[],at:[44,-66],one:'The market has imps, and a marriage that needs help. Catch six.',give:{xp:120},tip:'They run faster than you. Come round a corner at them.'},
 m2:{n:'It Is Not Far',b:'miresisters',row:2,col:0,need:['m1'],at:[-78,-47],one:'Three knights walk the marsh road every night, and the peat-cutters are afraid.',give:{xp:220},tip:'You do not have to fight them. You do have to answer them.'},
 m3:{n:'How Fast Can Your Mother Walk?',b:'tylon',row:0,col:2,need:[],at:[-112,-54],one:'A Tylon has come up out of the sea with a warning. Get the village to the high ridge.',give:{xp:240,charm:'ring'},tip:'Speak to each of them. They will follow you. Do not go back for anything.'},
 m4:{n:'The Right End of the Chain',b:'dreadrax',row:2,col:2,need:['m3'],at:[134,-68],one:'There is violet light in the dry river, and something is dragging chains.',give:{xp:360,charm:'tusk'},tip:'The winches still work. Lead it to one, catch the chain, and strike while it is held.'},
 m5:{n:'Hands at Your Sides',b:'bsangel',row:3,col:2,need:['m4'],at:[-122,-60],one:'The violet light went up out of the river, and now a shape hangs over the shore. The lighthouse keeper has walked out underneath it.',give:{xp:380,charm:'winter'},tip:'When her head turns, stand still. No sword, no shield. Do not run.'},
 q7:{n:'Hold the Gate',b:'ghoul',row:5,col:1,need:['q6','q2'],at:[0,44],one:'Everything that ran from the Red Hunger is coming up the south road at once.',give:{xp:600,charm:'golian'},tip:'The bell, the beacons, and each other. Nothing gets under the arch.'}};

/* ---------------------------------------------------------------- the pages of the book */
export const BOOK={
 gorecrawler:{n:'Gore-Crawler',s:'The Hive Lords of the Black Sea Corruption',e:'Seen, slain and opened',a:['The skull is fused bone and flesh. One eye remains, and the other is hollow.','Four crawling limbs break out of the back. More may form with age.','The claws carry an ichor that numbs you, and then dissolves you.'],m:['Fire closes its wounds for good.','Burn the brood sacs, or it will never end.','Loud, resonant sound drives it away.'],q:'Look up first.'},
 splittongue:{n:'Split-Tongue',s:'Gore-Crawler That Kills From Afar',e:'Seen, slain and opened',a:['Two spears of sharpened bone lie coiled in its throat.','Each tongue moves alone, tasting the air for warmth.','The hooked tips will punch through a tower shield.'],m:['Get down the moment its mouth falls open.','It must draw back to strike again. Move then.','Cut a tongue, and it will lose its grip.'],q:'If it is quiet above you, look above you.'},
 ghoulmother:{n:'Ghoul Mother',s:'Brood Mistress of the Dark Lands',e:'Seen, slain and opened',a:['She has no eyes. She sees through the minds of her brood.','Six limbs of bone grow from her back.','The brood within her is endless.'],m:['Holy fire slows her healing.','Take the limbs, one by one.','Loud, blessed bells cut her off from her brood.'],q:'If she runs, do not wait to see what from.'},
 barlgorrath:{n:'Barlgorrath',s:'The Blood Terror, the Red Hunger',e:'Seen. Never slain',a:['No true eyes. Only hunger that sees.','Its ribs stand open around something that beats with the land itself.','Forty-eight meters, by the marks it left on the Wall.'],m:['None. Its weakness is unknown.','Leave when the Ghoul Mothers flee.','If you hear its heart, run.'],q:'We do not speak its name in the sanctums.'},
 imptizzle:{n:'Imptizzle',s:'The Little Devils of a Bad Marriage',e:'Seen, caught and released',a:['As tall as your hand, and convinced that it is terrible.','It breeds in houses where people have stopped listening to each other.','It bites one hole in every loaf.'],m:['A colander, with a brick on top.','Do not accept kingdoms.','Mend the quarrel, and it will leave.'],q:'Mend the quarrel, and the mice are only mice.'},
 miresisters:{n:'The Mire Sisters',s:'Three Who Would Not Turn Back',e:'Seen, and spoken to',a:['Three knights, always three, always in the same order.','They went into the marsh to bring home a lost sister. They found her.','The first one looks back. The others never do.'],m:['Stop, and let all three pass.','Never step between them.','Bury the oldest armor, and that one rests.'],q:'Take your hat off, and say that it is not far.'},
 tylon:{n:'Tylon',s:'The Water Centaurs of the Shore',e:'Allies. Hear them out',a:['A crowned man or woman to the waist, and a great sea steed below.','They feel a storm in their teeth, a full day early.','They pay in pearls, and they do not haggle.'],m:['They are allies.','If they tell you to leave the coast, leave.','Never offer one a saddle.'],q:'Listen, and bring your mother.'},
 dreadrax:{n:'Dreadrax',s:'The Void Devourer',e:'Seen, slain and opened',a:['The bones of a hunter that was old when the elves were young.','A violet light has moved into the skull, and it is hungry.','Someone has bolted iron and skulls to its legs.'],m:['The chains still work. Catch one, and hold on.','Break the jaw at the hinge.','Do not let it feed.'],q:'Know which end of the chain you are on.'},
 bsangel:{n:'Black Sea Angel',s:'The Arrow of a Greater Archer',e:'Only the shape of her. Never slain by us',a:['She came once, out of the dark between the stars. A dragon ate her.','Her ribs fold over her like hands, and then go on, and become wings.','What hung over the shore was not her. It was a thing that remembers her.'],m:['Keep your hands at your sides.','Do not eat, drink or keep any part of her.','Do not answer, even to be polite.'],q:'It is all right. It is all right. It is all right.'},
 ghoul:{n:'Ghoul',s:'The Common Hunger',e:'Seen, slain and opened',a:['A dead man, starved down to rope and bone.','It can smell spilled blood from across a valley.','It shambles until it scents you. Then it sprints.'],m:['Take the head, or burn the body.','Fight in a doorway, one at a time.','Fire will turn a small pack.'],q:'Bury your dead the same night.'}};

export const SC={
/* ---------------- the chronicler ---------------- */
meet:[
 ['V','You are standing on my foot.'],
 ['H','I am nowhere near your foot.'],
 ['V','No. But you were about to be. People walk in here looking up at the Wall, and I have only the one good one left.'],
 ['V','Vordain. Chronicler to the Grey Knights. I write down what we kill, so that the next boy knows where to hit it.'],
 {if:g=>g.with('D'),then:[['D','You have drawn it with its mouth shut. It never had its mouth shut.']],else:[['S','You have left pages empty.']]},
 ['V','Yes. The last artist went out to get a better look. I have his pencils. He did not need them back.'],
 {ask:[
  {t:'"What do you need?"',say:'What do you need?',do:{V:4},then:[['V','Eyes that come home. I have ten blank pages, and I would like to die with none.'],['V','Bring me one creature at a time. I do the drawing. You do the other part.']]},
  {t:'"Why should Rangers fill a human book?"',say:'Why should Rangers fill a human book?',do:{S:4},then:[['V','Because they do not only eat humans.'],['H','...'],['H','Fair.']]},
  {t:'"You are dying."',say:'You are dying.',do:{Y:6},then:[['V','Everybody here is dying, Captain. I am simply better organised.'],['Y','I would like to listen to that chest.'],['V','Finish the page on ghouls, and you may listen to whatever you like.']]}]},
 ['V','There are clicking sounds on the south road. Three sentries have looked down, to see where it was coming from.'],
 ['V','Look up first. It is the only advice in this book that everybody forgets.'],
 {do:{f:'met'}}],
v0:[['V','The ink is dry and I am still here. Pick a page.']],
v1:[['V','Four limbs from the back. I had written two. Two men died of my arithmetic.'],['H','You could not have known.'],['V','No. But I had written it down as if I did.']],
v2:[['V','They hate the bell. I did wonder. It has been rung for the dead in this yard for four hundred years, and it seems that the dead have opinions.']],
v3:[['V','A sound like someone clearing his throat. Marta heard it. She said, oh. She sounded annoyed.'],['V','I still have the belt. I was holding on to it.'],['H','That page was yours.'],['V','That page was hers.']],
v4:[['V','So it has a king. I have drawn it smaller than it is. I would like the boys to sleep.']],
v6:[['V','You heard its heart.'],['H','I heard it.'],['V','Then we have both heard it, and we are both standing here. That is two people in four hundred years.'],['V','I am not going to draw it, Captain. I will leave the page, and I will write what it did to the grass.']],
m1v:[['V','You have brought me a report about a pig.'],['H','It is accurate.'],['V','It is the best page in the book.']],
m2v:[['V','My father told them it was not far. So did his. What did you say?'],['H','The truth, more or less.'],['V','I do not know what we will do on the day that it is true.']],
m3v:[['V','All of them? Even the mother?'],['H','She complained the whole way.'],['V','Good. The ones who complain are breathing.']],
m4v:[['V','Forty men on those chains, once. I met one of them. He asked me to write down that it let them go.'],['V','I have written it down. I do not know what else to do with it.']],
m5v:[['V','Show me your hands.'],['H','They are at my sides.'],['V','There was only ever one of her, Captain, and a dragon ate her, before there were kings. That was not her. That was what came out of the river, wearing her.'],['V','Good. Keep them there until the morning. Draw no circles.']],
end:[
 ['V','That was the last page.'],
 ['H','You left one empty.'],
 ['V','I left that one empty on purpose. A finished book makes people stupid. They stop looking.'],
 {if:g=>g.with('Y'),then:[['Y','Now you will sit down, and I will listen to your chest.'],['V','A bargain is a bargain.']],else:[['S','His soul is tired. It is not leaving yet.']]},
 ['V','Would you carry a copy north? Somebody will need it. They always think that they will not.'],
 ['H','I will carry it.'],
 ['V','Look up first, Captain.'],
 ['H','And you.']],

/* ---------------- south road ---------------- */
q1see:[['H','Clicking. In the branches.']],
q1done:[{if:g=>g.with('D'),then:[['D','It fell on me. I would like it written down that it fell on me, and that I was very calm.']],else:[['Y','Nobody touch the claws. I mean it. Nobody touches the claws.']]},['H','Four limbs from the back. He wrote two.']],
q2go:[['G','Captain! They came over the Wall. They came right over it, like it was a garden fence!'],['H','The bell. Does it still ring?'],['G','It has not been rung in years, ma\'am. It wakes the children.'],['H','Wake the children.']],
q3see:[['S','Stop. Listen.'],['H','...Somebody is clearing his throat.'],['S','There is nobody there, Hannarial. Get behind a stone.']],
q3done:[['H','Very polite. Very dead.']],
q4see:[['Y','They are still warm. The sacs. They are all still warm.'],['H','Burn them.'],['Y','Yes. For once, yes.']],
q4done:[{if:g=>g.with('D'),then:[['D','That one had a crown. Sort of. If you were kind about it.']],else:[['S','They were hunters once. Someone taught them to be this.']]}],
q5see:[['S','Every grave is open. They were opened from the inside.'],['H','And her?'],['S','She is not in a grave. She is what the graves are for.']],
q5run:[['H','She is running.'],{if:g=>g.with('S'),then:[['S','From us?']],else:[['Y','From us?']]},['H','No.'],['H','...What is that sound?'],{if:g=>g.with('S'),then:[['S','That is a heart.']],else:[['Y','That is a heart. That is a very large heart.']]},['H','Back to the Wall. Do not look at it. Run.']],
q6done:[['G','Close it! Close the gate!'],['H','...'],['G','Is it going to climb over?'],['H','No. It is deciding if we are worth it.'],['H','Nobody move until it has decided.']],
q7go:[['G','There is something on the road, Captain. There is a lot of something on the road.'],['H','They are not attacking. They are running away, the same as we did. We are only in front of them.'],{if:g=>g.with('D'),then:[['D','Does that make it better?'],['H','No.']],else:[['Y','I will need more bandages.']]},['H','Shut the gate behind us.']],
q7mother:[['S','She has come back.'],['H','She has nowhere left to run to. Finish it.']],

/* ---------------- the market ---------------- */
m1go:[
 ['L','He put salt in the flour.'],
 ['J','I never touched the flour. She hid my good boot, and one of the candles is chewed.'],
 ['L','Chewed! By whom, Tam? By whom?'],
 ['H','How long have you two been shouting?'],
 ['L','Since Tuesday.'],
 {if:g=>g.with('Y'),then:[['Y','There is something on the shelf behind you. It is wearing a thimble.']],else:[['D','There is a very small man on your shelf. He is wearing a thimble.']]},
 ['I','I am TERRIBLE! I am the end of your house!'],
 ['H','There will be more than one of these. Which way did they go?']],
m1done:[
 ['I','I can offer you a kingdom!'],
 ['H','Which one?'],
 ['I','...'],
 ['I','The neighbor\'s pig?'],
 {ask:[
  {t:'"Tam. Say it to her. Not to me."',say:'Tam. Say it to her. Not to me.',do:{Y:8,V:4,f:'mended'},then:[['J','I sold the mule.'],['L','You sold the mule.'],['J','On Monday. I did not know how to tell you. I am sorry about the mule, Bette.'],['L','I liked that mule.'],['J','I know.'],['L','...I moved the boot.'],['I','Oh, that is disgusting. I am leaving.']]},
  {t:'"I will take the pig."',say:'I will take the pig.',do:{D:10,f:'pig'},then:[['I','Done! It is a very good pig!'],['J','That is my pig.'],['H','You have a quarrel, and no pig. I would work on the first thing.'],['L','...She is right about you, Tam.'],['J','She has just met me!']]},
  {t:'"Colander. Brick."',say:'Colander. Brick.',do:{S:6,D:2},then:[['I','You would not dare.'],['S','She would.'],['L','It is quiet now. It is so quiet, Tam. What did you say to me on Monday?'],['J','I said that I sold the mule.']]}]}],

/* ---------------- the marsh ---------------- */
m2see:[
 {if:g=>g.with('S'),then:[['S','Three of them. They are not hunting. They are walking someone home.']],else:[['Y','Three of them, in a line. Look at the last one\'s boots.']]},
 ['H','Off the road. Hoods down.'],
 ['N','The first one passes. The second one passes. The third one stops.'],
 ['R','Is it far?'],
 {ask:[
  {t:'"No, sister. Not far now."',say:'No, sister. Not far now.',do:{Y:6,V:6,S:-2,f:'notfar'},then:[['R','Thank you.'],['R','You have kind boots.'],['N','She walks on. The water she leaves in the road is red, and then it is only water.']]},
  {t:'"You found her. You can stop looking."',say:'You found her. You can stop looking.',do:{S:10,f:'buryit'},then:[['R','...'],['R3','We do not stop.'],['H','I know. I have said that too.'],['R3','Then you know what we need.'],['H','Tell me where she is.'],['R3','Under the alders. Under all of us.']]},
  {t:'(Draw your sword.)',do:{D:6,Y:-6,f:'fightit'},then:[['R','Oh.'],['R3','Form up.']]}],time:0}],
m2bury:[['H','The oldest armor. It was under the roots the whole time.'],['H','Whoever you were, somebody came for you. It took them a long time, but they came.'],['R3','...Is it far?'],['H','You are home.'],['N','Where there were three, there are two sets of footprints. They are walking side by side.']],
m2fight:[['H','I did not think they would thank us. I did think that it would feel like something.']],
m2pass:[['H','My mother used to say that. Not far now. It was always far.']],

/* ---------------- the shore ---------------- */
m3go:[
 ['T','You are the ones with the red cloaks. Good. You look as if you can carry things.'],
 ['H','And you are a horse with a crown.'],
 ['T','I am a great many things. This morning I am in a hurry.'],
 ['T','How fast can her mother walk?'],
 ['B','She has a bad knee! I keep telling him, she has a bad knee, and it is a beautiful day!'],
 ['T','It is a beautiful day. The sea has gone very flat. Look at it. Do you know what holds its breath like that?'],
 ['H','How long?'],
 ['T','You will want to begin now. Take them to the high ridge. Do not let them go back for the clock. There is always a clock.'],
 ['O','It is my good clock!']],
m3ma:[['O','I am not getting on that horse.'],['T','I am not a horse, madam.'],['O','He has a tail.'],['T','I have a very fine tail. Hold on to the mane, and do not mention it again.']],
m3done:[
 ['B','It is gone. The whole street. It is just gone.'],
 ['T','The street is gone. Count the people.'],
 ['B','...All of them. We are all here.'],
 ['T','Then nothing is gone.'],
 {ask:[
  {t:'"You could have let them drown. Why did you come?"',say:'You could have let them drown. Why did you come?',do:{T:6,S:3},then:[['T','She sells buttons. We have no use for buttons. We buy them every month.'],['T','Do you know how rare it is, to be looked at every month by somebody who only wants to know if you prefer the blue?']]},
  {t:'"Next time, bring a warning a day early."',say:'Next time, bring a warning a day early.',do:{D:5},then:[['T','I did. Yesterday. They offered me soup.']]}]},
 ['O','I left the clock.'],
 ['T','I have the clock, madam.']],
m4see:[['H','Violet light. In a river with no water in it.'],{if:g=>g.with('D'),then:[['D','It has chains on. Somebody lost a very big dog.']],else:[['S','There is no soul in it. There is only a hole, and the hole is hungry.']]}],
m4done:[['H','Forty men could not hold it.'],{if:g=>g.with('S'),then:[['S','Forty men were pulling. You only asked it to stand still.']],else:[['Y','You are bleeding from four places. Sit.']]}],
m5go:[
 {if:g=>g.with('S'),then:[['S','I will not look at that. I will look at your back. Tell me when to walk.']],else:[['Y','What is that in the sky?']]},
 ['H','That is why the birds stopped.'],
 ['H','Listen to me. When her head turns, you stand still. Hands at your sides. You are a post. You are a very boring post.'],
 ['H','There is a man out there. We go and get him, and we come back.']],
m5keep:[['K','It is all right.'],['H','Look at me. Not at her. What is your name?'],['K','It is all right.'],['H','Then hold my sleeve. That is all you have to do. Hold my sleeve, and walk.']],
m5done:[['K','...It is Wat. My name is Wat.'],['H','Hello, Wat.'],['K','She said that it was all right. She was so sure. I have never in my life been that sure of anything.'],['H','I know. Do not draw it. Do not write it down. Go and sit by the fire, and be unsure.']],
/* ---------------- fires ---------------- */
campS:[
 {if:g=>g.done.q3&&!g.f.cS1,then:[{do:{f:'cS1',S:5}},['H','You heard it before I did.'],['S','It had swallowed eleven people. They were all still trying to warn me.'],['H','And you told me to get behind a stone.'],['S','It seemed the short version.']]},
 {if:g=>g.done.q6&&!g.f.cS2,then:[{do:{f:'cS2',S:8}},['S','I looked at it.'],['H','I told you not to.'],['S','I wanted to know if it had a soul.'],['H','Does it?'],['S','It has everybody\'s.']]},
 {if:g=>g.done.m5&&!g.f.cS3,then:[{do:{f:'cS3',S:8}},['S','She was not sad. I expected her to be sad.'],['H','What was she?'],['S','Finished. I have never met anything that was finished before.']]},
 ['S','I am listening. Sit with me, if you like. We do not have to talk.']],
campY:[
 {if:g=>g.done.q1&&!g.f.cY1,then:[{do:{f:'cY1',Y:5}},['Y','Show me your hand.'],['H','It is a scratch.'],['Y','It is a scratch from something whose claws dissolve people. Show me your hand.'],['H','...'],['Y','Thank you. That was not so difficult. You are shaking, by the way.']]},
 {if:g=>g.done.m2&&!g.f.cY2,then:[{do:{f:'cY2',Y:8}},['Y','They went back in for her. All three of them.'],['H','Would you?'],['Y','For which one of you?'],['H','Any.'],['Y','Do not ask me questions that you know the answer to. It is a waste of tea.']]},
 {if:g=>g.done.m3&&!g.f.cY3,then:[{do:{f:'cY3',Y:6}},['Y','Nobody died today. I would like you to notice it. I never know what to do with my hands on a day when nobody dies.']]},
 ['Y','Eat something. I do not care what. Something that was not moving this morning.']],
campD:[
 {if:g=>g.done.m1&&!g.f.cD1,then:[{do:{f:'cD1',D:5}},['D','I want one.'],['H','You cannot have an imp.'],['D','I would feed it. I would take it for walks.'],['H','It would ruin your life.'],['D','Yes, but in a small way. I have only ever had it done in a large way.']]},
 {if:g=>g.done.m4&&!g.f.cD2,then:[{do:{f:'cD2',D:8}},['D','Did you see it look at us? Along the chain. One at a time.'],['H','I saw.'],['D','I have looked at people like that. I did not like it from the other end.']]},
 {if:g=>g.done.q6&&!g.f.cD3,then:[{do:{f:'cD3',D:6}},['D','I ran.'],['H','We all ran.'],['D','I ran and I was not even embarrassed. I think I am growing up. I hate it.']]},
 ['D','I am bored. That is the good kind of news, out here.']]};

export const ENDS=g=>{const f=g.f,o=[];
 o.push(['The market',f.mended?'Tam bought a mule. Bette named it. It bites him, and never her, and the house has been free of imps ever since.':f.pig?'The pig lives in the yard at Isdowrath. It has a rank. Nobody will say who gave it one.':'The colander still has a brick on it. Nobody has been brave enough to look.']);
 o.push(['The marsh road',f.buryit?'Two knights walk it now, side by side. The peat-cutters still take their hats off.':f.fightit?'The road is empty. On some nights the peat-cutters stop anyway, and wait for somebody to pass.':'They still ask. Everybody still says that it is not far.']);
 o.push(['The shore','There is a clock on the high ridge, on a flat stone, out of the wind. Somebody comes up out of the sea to wind it.']);
 o.push(['The lighthouse','Wat lights it again. He has stopped drawing. When people ask him how he is, he says that he is not sure, and he seems to enjoy it.']);
 o.push(['The Red Hunger','It has not come back. The grass will not grow where it stood. It stood there for a long time.']);
 o.push(['The book','Ten pages, and one left empty on purpose. It went north in a Ranger\'s coat.']);return o};
