from sqlalchemy import Column, Integer, String, Date, DateTime, Boolean
from sqlalchemy.orm import declarative_base

Base = declarative_base()

class Assignment(Base):
    __tablename__ = "assignments"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    subject = Column(String)
    due_date = Column(Date)
    done = Column(Boolean, default=False)
    estimated_minutes = Column(Integer)
    actual_minutes = Column(Integer)


class StudySession(Base):
    __tablename__ = "study_sessions"

    id = Column(Integer, primary_key=True)
    subject = Column(String, nullable=False)
    topic = Column(String)
    planned_minutes = Column(Integer)
    actual_minutes = Column(Integer)
    started_at = Column(DateTime(timezone=True), nullable=False)
    ended_at = Column(DateTime(timezone=True))  # empty while the session is running


class NewsArticle(Base):
    __tablename__ = "news_articles"

    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    description = Column(String)
    url = Column(String, unique=True, nullable=False)  # unique: no two rows can share a url
    source = Column(String)
    published_at = Column(DateTime(timezone=True), nullable=False)
    fetched_at = Column(DateTime(timezone=True), nullable=False)
