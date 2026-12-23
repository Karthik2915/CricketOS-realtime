import mongoose from 'mongoose';
import { config } from './config.js';
import { HistoricalPerformance, Player, Team, Tournament, User } from './models.js';
const norm=(s:string)=>s.normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu,'').trim().toLowerCase().replace(/\s+/g,' ');
const rows:any[] = [
['Dev Lad','Dev11',5,79,79,188.1,4,3,5.5,7.33,9,5],['Prasham Doshi','Dhuranders',5,71,35.5,124.56,5,3,8,13.33,1,1],['Pranav Markar','The Invincibles',6,68,22.67,154.55,5,3,8,17.33,3,3],['Vikash Singh','Dhuranders',5,66,22,137.5,5,4,7.62,8.25,2,1],['Abhinay Ohal','The Invincibles',6,63,12.6,146.52,6,6,10.31,9.17,5,2],['Kaushik Shetty','The Boys',4,48,24,165.52,4,1,12.25,49,0,0],['Deepak Singh','Dev11',4,36,9,150,4,2,8.7,14.5,0,0],['Aditya Shukla','The Invincibles',6,28,5.6,93.33,6,2,6.33,19,2,2],['Amit Chaube','The Boys',4,24,6,96,4,3,6.75,9,2,1],['Abhijeet Rajpurohit','Dhuranders',5,19,4.74,111.76,2,0,14,0,3,3],['Gaurav','The Boys',4,18,4.5,85.71,3,0,10.67,0,2,0],['Rishi Shukla','Dev11',5,12,4,94.74,5,4,7.62,8.25,2,1],['Karthik Shetty','The Boys',4,9,3,56.25,0,0,0,0,1,0],['Siddharth Mishra','The Invincibles',5,9,3,75,0,0,0,0,2,0],['Sarvesh Mishra','Dev11',4,7,3.5,58.33,3,2,12.67,19,1,1],['Harsh Shah','Dhuranders',3,5,5,83.33,5,4,7.62,8.25,2,1],['Piyush Singh','The Invincibles',3,5,2.5,62.5,0,0,0,0,0,0],['Nikunj Patil','The Invincibles',5,4,1.33,40,6,3,10.5,21,0,0],['Jayesh Parmar','Dev11',2,2,1,50,2,0,13,0,2,0],['Arjun Rathod','The Boys',3,2,2,50,3,1,9.75,26,2,0],['Om Patil','Dhuranders',1,1,1,33.33,3,2,10.8,9,0,0],['Vedant (Kaalu)','Dev11',0,0,0,0,1,1,5,5,1,0],['Vedant Chavan','Dhuranders',0,0,0,0,0,0,0,0,5,1],['Mann Rawal','The Boys',2,1,1,20,0,0,0,0,0,0]
];
const teams:any[]=[
['Dev11','DEV',['Dev Lad','Deepak Singh','Jayesh Parmar','Rishi Shukla','Sarvesh Mishra','Vedant (Kaalu)']],
['The Invincibles','Aditya',['Aditya Shukla','Abhinay Ohal','Nikunj Patil','Piyush Singh','Pranav Markar','Siddharth Mishra']],
['Dhuranders','Prasham',['Prasham Doshi','Abhijeet Rajpurohit','Harsh Shah','Om Patil','Vedant Chavan','Vikash Singh']],
['The Boys','Kaushik',['Kaushik Shetty','Amit Chaube','Karthik Shetty','Gaurav','Arjun Rathod','Mann Rawal']]
];
await mongoose.connect(config.MONGO_URI);
try {
 const organizer=await User.findOne({platformRole:'admin'}) || await User.findOne();
 if(!organizer) throw new Error('Create/login at least one user first; the tournament requires an organizerUserId.');
 let tournament:any=await Tournament.findOne({name:'Paradise Youth Star Cup',startDate:{$gte:new Date('2026-09-27T00:00:00+05:30'),$lt:new Date('2026-09-28T00:00:00+05:30')}});
 if(!tournament) tournament=await Tournament.create({name:'Paradise Youth Star Cup',city:'Not specified',ground:'Not specified',organizerUserId:organizer._id,organizerName:organizer.name,category:'community',ballType:'tennis',pitchType:'cement',format:'box_cricket',startDate:new Date('2026-09-27T00:00:00+05:30'),endDate:new Date('2026-09-27T23:59:00+05:30'),timezone:'Asia/Kolkata',status:'completed',auctionEnabled:false,captainCount:4});
 const playerMap=new Map<string,any>();
 for(const r of rows){const name=r[0], normalizedName=norm(name); let p:any=await Player.findOne({normalizedName}); if(!p)p=await Player.create({fullName:name,normalizedName,verified:true}); playerMap.set(name,p);}
 const teamMap=new Map<string,any>();
 for(const [name,captain,members] of teams){let t:any=await Team.findOne({tournamentId:tournament._id,name}); const squad=members.map((n:string)=>playerMap.get(n)._id); if(!t)t=await Team.create({tournamentId:tournament._id,name,shortName:name==='The Invincibles'?'INV':name==='Dhuranders'?'DHR':name==='The Boys'?'BOYS':'DEV',captainName:captain,squad,purse:0}); else {t.captainName=captain;t.squad=squad;await t.save();} teamMap.set(name,t);}
 for(const r of rows){const [name,team,battingInnings,runs,battingAverage,strikeRate,bowlingInnings,wickets,economy,bowlingAverage,dismissals,catches]=r; await HistoricalPerformance.updateOne({tournamentId:tournament._id,playerId:playerMap.get(name)._id},{$set:{teamId:teamMap.get(team)._id,battingInnings,runs,battingAverage,strikeRate,bowlingInnings,wickets,economy,bowlingAverage,dismissals,catches}},{upsert:true});}
 console.log(`Imported Paradise Youth Star Cup 2026: ${rows.length} players, ${teams.length} teams. Tournament ${tournament._id}`);
} finally {await mongoose.disconnect();}
